// Regras de gravação da função adao (Supabase) contra uma planilha fictícia em memória.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cadastrarGrade, LancamentoInvalido, registrar } from '../supabase/functions/adao/movimentacao.mjs';
import { catalogoOperacional, podeExecutar } from '../supabase/functions/adao/permissoes.mjs';
import { criarRequisicao } from '../supabase/functions/adao/requisicao.mjs';
import { criarPlanilha } from './planilha-ficticia.mjs';

const id = n => `123e4567-e89b-42d3-a456-42661417400${n}`;
const saldo = (planilha, codigo) => planilha.abas.Produtos.find(r => r[0] === codigo)[5];
const inicial = (planilha, codigo) => planilha.abas.Produtos.find(r => r[0] === codigo)[4];

test('entrada e saída com vários itens atualizam saldos e gravam pedido e movimentos', async () => {
  const p = criarPlanilha();
  assert.deepEqual(await registrar(p, { id: id(1), tipo: 'ENTRADA', itens: [{ codigo: 'MAT-001', quantidade: 5 }] }),
    { ok: true, id: id(1), itens: 1 });
  assert.equal(saldo(p, 'MAT-001'), 45);
  const r = await registrar(p, { id: id(2), tipo: 'SAIDA', setor: 'SET-02',
    itens: [{ codigo: 'MAT-001', quantidade: 2 }, { codigo: 'MAT-002', quantidade: 3 }] }, 'almox@hospital.test');
  assert.deepEqual(r, { ok: true, id: id(2), itens: 2 });
  assert.equal(saldo(p, 'MAT-001'), 43);
  assert.equal(saldo(p, 'MAT-002'), 27);
  assert.equal(inicial(p, 'MAT-001'), 40, 'saldo inicial nunca muda');
  assert.equal(p.abas.Pedidos.length, 2);
  assert.equal(p.abas.Movimentos.length, 3);
  const saida = p.abas.Movimentos.filter(m => m[1] === id(2));
  assert.deepEqual(saida.map(m => m[11]), [-2, -3]);
  assert.deepEqual(saida.map(m => [m[12], m[13]]), [[45, 43], [30, 27]]);
  assert.equal(p.abas.Pedidos[1][4], 'UTI');
  assert.equal(p.abas.Pedidos[1][9], 'almox@hospital.test', 'conta que enviou fica no pedido');
});

test('quantidade insuficiente recusa o pedido inteiro sem gravar nada', async () => {
  const p = criarPlanilha();
  await assert.rejects(registrar(p, { id: id(3), tipo: 'SAIDA', setor: 'SET-02',
    itens: [{ codigo: 'MAT-001', quantidade: 1 }, { codigo: 'MAT-002', quantidade: 31 }] }), LancamentoInvalido);
  assert.equal(saldo(p, 'MAT-001'), 40);
  assert.equal(saldo(p, 'MAT-002'), 30);
  assert.equal(p.gravacoes, 0);
});

test('reenviar o mesmo pedido não duplica; mesmo código com conteúdo diferente é recusado', async () => {
  const p = criarPlanilha();
  const pedido = { id: id(4), tipo: 'SAIDA', setor: 'SET-02', itens: [{ codigo: 'MAT-001', quantidade: 2 }] };
  const primeiro = await registrar(p, pedido);
  assert.deepEqual(await registrar(p, structuredClone(pedido)), primeiro);
  assert.equal(p.abas.Pedidos.length, 1);
  assert.equal(saldo(p, 'MAT-001'), 38);
  await assert.rejects(registrar(p, { ...pedido, itens: [{ codigo: 'MAT-001', quantidade: 3 }] }), /já foi usado/);
  assert.equal(saldo(p, 'MAT-001'), 38);
});

test('códigos repetidos no mesmo pedido são somados', async () => {
  const p = criarPlanilha();
  await registrar(p, { id: id(5), tipo: 'SAIDA', setor: 'SET-02',
    itens: [{ codigo: 'MAT-001', quantidade: 2 }, { codigo: 'MAT-001', quantidade: 3 }] });
  assert.equal(saldo(p, 'MAT-001'), 35);
  assert.equal(p.abas.Movimentos.length, 1);
});

test('saída exige setor cadastrado; produto desconhecido e quantidade inválida são recusados', async () => {
  const p = criarPlanilha();
  await assert.rejects(registrar(p, { id: id(6), tipo: 'SAIDA', setor: 'X', itens: [{ codigo: 'MAT-001', quantidade: 1 }] }), /setor/);
  await assert.rejects(registrar(p, { id: id(6), tipo: 'ENTRADA', itens: [{ codigo: 'NAO-EXISTE', quantidade: 1 }] }), /não cadastrado/);
  await assert.rejects(registrar(p, { id: id(6), tipo: 'ENTRADA', itens: [{ codigo: 'MAT-001', quantidade: 1.5 }] }), /inteira/);
  await assert.rejects(registrar(p, { id: 'nao-e-uuid', tipo: 'ENTRADA', itens: [{ codigo: 'MAT-001', quantidade: 1 }] }), /inválido/);
  assert.equal(p.gravacoes, 0);
});

test('com a aba Operadores preenchida, o pedido exige um nome da lista e grava quem lançou', async () => {
  const p = criarPlanilha({ operadores: ['Ana Souza', 'Bruno Lima'] });
  const base = { tipo: 'SAIDA', setor: 'SET-02', itens: [{ codigo: 'MAT-001', quantidade: 1 }] };
  await assert.rejects(registrar(p, { ...base, id: id(7) }), /quem está lançando/);
  await assert.rejects(registrar(p, { ...base, id: id(7), operador: 'Desconhecido' }), /quem está lançando/);
  assert.equal(p.gravacoes, 0);
  await registrar(p, { ...base, id: id(7), operador: ' Ana Souza ' });
  assert.equal(p.abas.Pedidos[0][8], 'Ana Souza');
  assert.equal(p.abas.Movimentos[0][15], 'Ana Souza');
});

test('sem aba Operadores, o pedido continua funcionando como antes', async () => {
  const p = criarPlanilha();
  await registrar(p, { id: id(8), tipo: 'ENTRADA', itens: [{ codigo: 'MAT-002', quantidade: 1 }] });
  assert.equal(p.abas.Pedidos[0][8], '');
});

test('grade cadastra novos, ignora repetição idêntica e recusa conflito sem gravar parte', async () => {
  const p = criarPlanilha();
  const novo = [{ codigo: 'MAT-NOVO', quantidade: 0, descricao: 'Material de teste', unidade: 'un', categoria: 'Sem categoria' }];
  assert.deepEqual(await cadastrarGrade(p, novo), { novos: 1 });
  assert.deepEqual(p.abas.Produtos.at(-1), ['MAT-NOVO', 'Material de teste', 'Sem categoria', 'UN', 0, 0]);
  assert.deepEqual(await cadastrarGrade(p, novo), { novos: 0 });
  const antes = p.abas.Produtos.length;
  await assert.rejects(cadastrarGrade(p, [{ codigo: 'OUTRO', quantidade: 1 }, { ...novo[0], descricao: 'Outra descrição' }]), /dados diferentes/);
  assert.equal(p.abas.Produtos.length, antes);
});

test('perfis: colaborador só lança; catálogo do colaborador não leva custo nem referência', () => {
  assert.ok(podeExecutar('colaborador', 'pedido'));
  assert.ok(!podeExecutar('colaborador', 'base'));
  assert.ok(!podeExecutar('colaborador', 'grade'));
  assert.ok(podeExecutar('gestor', 'base'));
  assert.ok(!podeExecutar(null, 'perfil'));
  const c = catalogoOperacional([{ codigo: 'A', descricao: 'd', categoria: 'c', unidade: 'UN', saldo: 1, custo: 9, cmdReferencia: 2 }],
    [{ codigo: 'S', nome: 'Setor' }], ['Ana']);
  assert.deepEqual(c.produtos[0], { codigo: 'A', descricao: 'd', categoria: 'c', unidade: 'UN', saldo: 1 });
  assert.deepEqual(c.operadores, ['Ana']);
});

test('servidor: sem login não entrega dados; colaborador não acessa a base; origem estranha é barrada', async () => {
  const executadas = [];
  const servir = criarRequisicao({
    async identificar(token) { return { invalido: null, colab: { email: 'c@x.test', email_confirmed_at: '1' }, gestor: { email: 'g@x.test', email_confirmed_at: '1' } }[token]; },
    async consultarPerfil(email) { return email.startsWith('c') ? 'colaborador' : 'gestor'; },
    async executar(pedido) { executadas.push(pedido); return { ok: true }; },
  });
  const chamar = (acao, token, origem = 'https://davilameudd-byte.github.io') => servir(new Request('https://f.test', {
    method: 'POST', body: JSON.stringify({ acao }),
    headers: { origin: origem, ...(token ? { authorization: 'Bearer ' + token } : {}) },
  }));
  assert.equal((await chamar('base')).status, 401);
  assert.equal((await chamar('base', 'invalido')).status, 401);
  assert.equal((await chamar('base', 'colab')).status, 403);
  assert.equal((await chamar('grade', 'colab')).status, 403);
  assert.equal((await chamar('pedido', 'colab')).status, 200);
  assert.equal((await chamar('base', 'gestor', 'https://outro.site')).status, 403);
  assert.equal((await chamar('base', 'gestor')).status, 200);
  assert.deepEqual(executadas.map(e => [e.acao, e.usuario]), [['pedido', 'c@x.test'], ['base', 'g@x.test']]);
});

test('todos os módulos da função carregam juntos (pega erro de sintaxe e importação)', async () => {
  const planilha = await import('../supabase/functions/adao/planilha.mjs');
  assert.equal(typeof planilha.lerBase, 'function');
  assert.equal(typeof planilha.abrirPlanilha, 'function');
});
