// Inventário: abrir/encerrar um inventário e registrar contagens (quantidade, lote, validade) por material.
// As abas são criadas pela própria função quando faltam; a contagem guarda o saldo do sistema naquele instante.
import { anexar, celulas, fuso, ids, LancamentoInvalido, lerOperadores } from './movimentacao.mjs';

export const ABAS_INVENTARIO = {
  Inventarios: ['inventario_id', 'nome', 'aberto_em', 'status', 'encerrado_em', 'aberto_por'],
  Contagens: ['linha_id', 'contagem_id', 'inventario_id', 'data_hora', 'codigo', 'descricao', 'unidade',
    'saldo_sistema', 'quantidade_contada', 'lote', 'validade', 'operador', 'conta'],
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const exigir = (condicao, mensagem) => { if (!condicao) throw new LancamentoInvalido(mensagem); };
const agoraLocal = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T');

export function inventarioAberto(linhas) {
  const abertos = linhas.filter(r => r[0] && r[3] === 'ABERTO');
  const r = abertos.at(-1);
  return r ? { id: String(r[0]), nome: String(r[1]), aberto: String(r[2]) } : null;
}

export async function gerirInventario(planilha, dados, conta = '') {
  await planilha.garantirAbas(ABAS_INVENTARIO);
  const [linhas] = await planilha.ler(['Inventarios!A2:F']);
  if (dados?.acao === 'abrir') {
    const id = dados.id;
    exigir(typeof id === 'string' && UUID.test(id), 'Pedido inválido.');
    const repetido = linhas.find(r => r[0] === id);
    if (repetido) return { ok: true, id };
    exigir(!inventarioAberto(linhas), 'Já existe um inventário aberto. Encerre-o antes de abrir outro.');
    const nome = String(dados.nome || '').trim();
    exigir(nome && nome.length <= 80, 'Dê um nome ao inventário (até 80 caracteres).');
    await planilha.anexar('Inventarios!A:F', [[id, nome, agoraLocal(), 'ABERTO', '', conta]]);
    return { ok: true, id };
  }
  if (dados?.acao === 'encerrar') {
    const i = linhas.findIndex(r => r[0] === dados.id);
    exigir(i >= 0, 'Inventário não encontrado.');
    if (linhas[i][3] === 'ENCERRADO') return { ok: true, id: dados.id };
    await planilha.atualizar(`Inventarios!D${i + 2}:E${i + 2}`, [['ENCERRADO', agoraLocal()]]);
    return { ok: true, id: dados.id };
  }
  exigir(false, 'Ação de inventário inválida.');
}

export async function registrarContagem(planilha, dados, conta = '') {
  await planilha.garantirAbas(ABAS_INVENTARIO);
  const { id, codigo } = dados || {};
  exigir(typeof id === 'string' && UUID.test(id) && typeof codigo === 'string' && codigo.trim(), 'Contagem inválida.');
  const linhasContadas = Array.isArray(dados.linhas) ? dados.linhas : [];
  exigir(linhasContadas.length >= 1 && linhasContadas.length <= 20, 'Informe de 1 a 20 lotes.');
  const itens = linhasContadas.map(l => {
    const quantidade = l?.quantidade;
    const lote = String(l?.lote ?? '').trim();
    const validade = String(l?.validade ?? '').trim();
    exigir(Number.isSafeInteger(quantidade) && quantidade >= 0, 'A quantidade contada deve ser um número inteiro, zero ou maior.');
    exigir(lote.length <= 40, 'O lote tem no máximo 40 caracteres.');
    exigir(validade === '' || (/^\d{4}-\d{2}-\d{2}$/.test(validade) && !Number.isNaN(Date.parse(validade))), 'Validade inválida.');
    return { quantidade, lote, validade };
  });
  const operador = typeof dados.operador === 'string' ? dados.operador.trim() : '';
  const [[inventarios, contagens, produtos], operadores] = await Promise.all([
    planilha.ler(['Inventarios!A2:F', 'Contagens!A2:M', 'Produtos!A2:F']), lerOperadores(planilha),
  ]);
  if (contagens.some(r => r[1] === id)) return { ok: true, id, linhas: itens.length };
  const inventario = inventarioAberto(inventarios);
  exigir(inventario, 'Nenhum inventário aberto no momento. Peça à gestão para abrir um.');
  if (operadores.length) exigir(operadores.includes(operador), 'Selecione quem está contando.');
  const produto = produtos.find(r => String(r[0]) === codigo.trim());
  exigir(produto, 'Material não cadastrado: ' + codigo);
  const [cod, descricao, , unidade, , saldo] = produto;
  const data = agoraLocal();
  await planilha.anexar('Contagens!A:M', itens.map((l, i) => [
    `${id}-${i + 1}`, id, inventario.id, data, String(cod), descricao, unidade, saldo, l.quantidade, l.lote, l.validade, operador, conta,
  ]));
  return { ok: true, id, linhas: itens.length, inventario: inventario.nome };
}

// Ajuste de estoque a partir da última contagem de cada material no inventário.
// Aplica a diferença (contado − sistema no momento da contagem) ao saldo atual, preservando
// as entradas e saídas feitas depois da contagem. Grava como lançamento tipo AJUSTE:
// em Movimentos, a coluna codigo_setor guarda o id da contagem, o que impede ajustar duas vezes.
export async function ajustarEstoque(planilha, dados, conta = '') {
  const { id, inventario } = dados || {};
  exigir(typeof id === 'string' && UUID.test(id) && typeof inventario === 'string' && inventario, 'Ajuste inválido.');
  const codigos = Array.isArray(dados.codigos) ? [...new Set(dados.codigos.map(c => String(c).trim()).filter(Boolean))].sort() : [];
  exigir(codigos.length >= 1 && codigos.length <= 500, 'Selecione de 1 a 500 materiais para ajustar.');
  const operador = typeof dados.operador === 'string' ? dados.operador.trim() : '';
  const [[pedidos, produtos, inventarios, contagens, movimentos], operadores] = await Promise.all([
    planilha.ler(['Pedidos!A2:H', 'Produtos!A2:F', 'Inventarios!A2:F', 'Contagens!A2:M', 'Movimentos!A2:E']),
    lerOperadores(planilha),
  ]);
  const anterior = pedidos.find(r => r[0] === id);
  if (anterior) return { ok: true, id, itens: anterior[5] };
  if (operadores.length) exigir(operadores.includes(operador), 'Selecione quem está fazendo o ajuste.');
  const inv = inventarios.find(r => r[0] === inventario);
  exigir(inv, 'Inventário não encontrado.');
  const ajustadas = new Set(movimentos.filter(r => r[3] === 'AJUSTE').map(r => String(r[4])));
  const porContagem = new Map();
  for (const r of contagens) {
    if (r[2] !== inventario) continue;
    const c = porContagem.get(r[1]) || { id: String(r[1]), codigo: String(r[4]), data: String(r[3]), sistema: r[7], contado: 0 };
    c.contado += r[8];
    porContagem.set(r[1], c);
  }
  const ultima = new Map();
  for (const c of porContagem.values()) {
    const a = ultima.get(c.codigo);
    if (!a || c.data >= a.data) ultima.set(c.codigo, c);
  }
  const catalogo = new Map(produtos.map((r, i) => [String(r[0]), { r, linha: i + 1 }]));
  const agora = new Date();
  const dataUtc = agora.toISOString();
  const serial = Date.parse(fuso.format(agora).replace(' ', 'T') + 'Z') / 86400000 + 25569;
  const destino = 'Inventário: ' + inv[1];
  const linhas = [], requests = [];
  for (const codigo of codigos) {
    const c = ultima.get(codigo);
    exigir(c, 'Material sem contagem neste inventário: ' + codigo);
    exigir(!ajustadas.has(c.id), 'O material ' + codigo + ' já foi ajustado com esta contagem.');
    const diferenca = c.contado - c.sistema;
    if (!diferenca) continue;
    const produto = catalogo.get(codigo);
    exigir(produto, 'Material não cadastrado: ' + codigo);
    const [, descricao, categoria, unidade, , saldoAnterior] = produto.r;
    const saldo = saldoAnterior + diferenca;
    exigir(Number.isSafeInteger(saldoAnterior) && Number.isSafeInteger(saldo), 'Revise o saldo do material ' + codigo + '.');
    exigir(saldo >= 0, 'O ajuste deixaria saldo negativo em ' + descricao + '. Saldo atual: ' + saldoAnterior + ' ' + unidade + '.');
    linhas.push([id + '-' + (linhas.length + 1), id, serial, 'AJUSTE', c.id, destino, codigo, descricao, categoria, unidade,
      Math.abs(diferenca), diferenca, saldoAnterior, saldo, dataUtc, operador]);
    requests.push({ updateCells: { start: { sheetId: ids.produtos, rowIndex: produto.linha, columnIndex: 5 },
      rows: [celulas([saldo])], fields: 'userEnteredValue' } });
  }
  exigir(linhas.length, 'Nenhuma divergência para ajustar nos materiais escolhidos.');
  requests.push(anexar(ids.pedidos, [[id, serial, 'AJUSTE', inventario, destino, linhas.length, dataUtc, 'ajuste-inventario', operador, conta]], 1),
    anexar(ids.movimentos, linhas, 2));
  await planilha.gravar(requests);
  return { ok: true, id, itens: linhas.length };
}
