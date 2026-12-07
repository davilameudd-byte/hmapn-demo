// Inventário: abrir/encerrar um inventário e registrar contagens (quantidade, lote, validade) por material.
// As abas são criadas pela própria função quando faltam; a contagem guarda o saldo do sistema naquele instante.
import { LancamentoInvalido, lerOperadores } from './movimentacao.mjs';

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
