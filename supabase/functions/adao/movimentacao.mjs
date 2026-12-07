export const ids = { produtos: 101, pedidos: 103, movimentos: 104 };
export const fuso = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});

export class LancamentoInvalido extends Error {}

export async function lerOperadores(planilha) {
  const linhas = await planilha.lerOpcional('Operadores!A2:A');
  return [...new Set(linhas.map(r => String(r[0] ?? '').trim()).filter(Boolean))];
}
const exigir = (condicao, mensagem) => {
  if (!condicao) throw new LancamentoInvalido(mensagem);
};
export const celulas = valores => ({ values: valores.map(valor => ({
  userEnteredValue: typeof valor === 'number' ? { numberValue: valor } : { stringValue: String(valor) },
})) });

export function anexar(sheetId, linhas, data) {
  const rows = linhas.map(celulas);
  if (data !== undefined) {
    for (const row of rows) row.values[data].userEnteredFormat = {
      numberFormat: { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm:ss' },
    };
  }
  return { appendCells: { sheetId, rows, fields: data === undefined
    ? 'userEnteredValue' : 'userEnteredValue,userEnteredFormat.numberFormat' } };
}

async function normalizar(entrada) {
  const { id, tipo, itens } = entrada || {};
  exigir(typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) &&
    ['ENTRADA','SAIDA'].includes(tipo) && Array.isArray(itens) && itens.length > 0 && itens.length <= 200,
  'Pedido inválido. Inclua entre 1 e 200 itens.');
  const setor = tipo === 'SAIDA' ? String(entrada.setor || '') : '';
  const operador = typeof entrada.operador === 'string' ? entrada.operador.trim() : '';
  exigir(operador.length <= 120, 'Nome do operador inválido.');
  const totais = new Map();
  for (const item of itens) {
    exigir(typeof item?.codigo === 'string' && item.codigo.trim() && Number.isSafeInteger(item.quantidade) && item.quantidade > 0,
      'Informe uma quantidade inteira positiva para cada produto.');
    const soma = (totais.get(item.codigo) || 0) + item.quantidade;
    exigir(Number.isSafeInteger(soma), 'Quantidade acima do limite numérico.');
    totais.set(item.codigo, soma);
  }
  const lista = [...totais].sort(([a], [b]) => a.localeCompare(b));
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([tipo, setor, lista])));
  const assinatura = btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_');
  return { id, tipo, setor, operador, lista, assinatura };
}

// conta: e-mail verificado da sessão que enviou o pedido (pode ser a conta compartilhada).
export async function registrar(planilha, dados, conta = '') {
  const { id, tipo, setor, operador, lista, assinatura } = await normalizar(dados);
  const [[pedidos, produtos, setores], operadores] = await Promise.all([
    planilha.ler(['Pedidos!A2:H','Produtos!A2:F','Setores!A2:B']), lerOperadores(planilha),
  ]);
  const anterior = pedidos.find(r=>r[0]===id);
  if (anterior) {
    exigir(anterior[7] === assinatura, 'Este código já foi usado em outro pedido.');
    return { ok:true, id, itens:anterior[5] };
  }
  // Com a aba Operadores preenchida, todo pedido novo precisa de um nome dessa lista.
  if (operadores.length) exigir(operadores.includes(operador), 'Selecione quem está lançando o pedido.');
  const destino = tipo === 'SAIDA' ? setores.find(r=>r[0]===setor)?.[1] : '';
  exigir(tipo === 'ENTRADA' || destino, 'Selecione um setor cadastrado.');
  const agora = new Date();
  const dataUtc = agora.toISOString();
  const serial = Date.parse(fuso.format(agora).replace(' ', 'T') + 'Z') / 86400000 + 25569;
  const catalogo = new Map(produtos.map((r, i) => [String(r[0]), { r, linha:i+1 }]).filter(([c])=>c!=='undefined'));
  const movimentos = [];
  const requests = lista.map(([codigo, quantidade], i) => {
    const produto = catalogo.get(codigo);
    exigir(produto, 'Produto não cadastrado: ' + codigo);
    const [, descricao, categoria, unidade, , saldoAnterior] = produto.r;
    const variacao = tipo === 'SAIDA' ? -quantidade : quantidade;
    const saldo = saldoAnterior + variacao;
    exigir(Number.isSafeInteger(saldoAnterior) && Number.isSafeInteger(saldo), 'Revise o saldo do material ' + codigo + '.');
    exigir(saldo >= 0, 'Estoque insuficiente para ' + descricao + '. Disponível: ' + saldoAnterior + ' ' + unidade + '.');
    movimentos.push([id+'-'+(i+1), id, serial, tipo, setor, destino, codigo, descricao, categoria, unidade,
      quantidade, variacao, saldoAnterior, saldo, dataUtc, operador]);
    return { updateCells: { start: { sheetId:ids.produtos, rowIndex:produto.linha, columnIndex:5 },
      rows:[celulas([saldo])], fields:'userEnteredValue' } };
  });
  requests.push(anexar(ids.pedidos, [[id, serial, tipo, setor, destino, lista.length, dataUtc, assinatura, operador, conta]], 1),
    anexar(ids.movimentos, movimentos, 2));
  await planilha.gravar(requests);
  return { ok:true, id, itens:lista.length };
}

export async function cadastrarGrade(planilha, itens) {
  exigir(Array.isArray(itens) && itens.length > 0 && itens.length <= 2000, 'Envie entre 1 e 2.000 materiais.');
  const [linhas] = await planilha.ler(['Produtos!A2:F']);
  const existentes = new Map(linhas.filter(r=>r[0]).map(r=>[String(r[0]),r]));
  const codigos = new Set();
  const novos = [];
  for (const item of itens) {
    const codigo = typeof item?.codigo === 'string' ? item.codigo.trim() : '';
    exigir(codigo && codigo.length <= 64 && !codigos.has(codigo) &&
      Number.isSafeInteger(item.quantidade) && item.quantidade >= 0, 'Confira os códigos, os saldos e os itens duplicados.');
    codigos.add(codigo);
    const descricao = String(item.descricao || codigo).trim();
    const categoria = String(item.categoria || 'Sem categoria').trim();
    const unidade = String(item.unidade || 'SEM_UNIDADE').trim().toUpperCase();
    exigir([descricao, categoria, unidade].every(v=>v && v.length<=256), 'A grade tem campos inválidos.');
    const linha = [codigo, descricao, categoria, unidade, item.quantidade, item.quantidade];
    const anterior = existentes.get(codigo);
    if (!anterior) novos.push(linha);
    else exigir(linha.slice(0,5).every((v,i)=>v===anterior[i]), 'O código '+codigo+' já existe com dados diferentes.');
  }
  if (novos.length) await planilha.gravar([anexar(ids.produtos, novos)]);
  return { novos:novos.length };
}
