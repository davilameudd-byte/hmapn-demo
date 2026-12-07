// Inventário: abrir/encerrar, contagem com lotes, contagem cega e indicadores de divergência.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerirInventario, registrarContagem } from '../supabase/functions/adao/inventario.mjs';
import { podeExecutar } from '../supabase/functions/adao/permissoes.mjs';
import { historicoInventarios, medirInventario } from '../logistica.js';
import { criarPlanilha } from './planilha-ficticia.mjs';

const id = n => `223e4567-e89b-42d3-a456-4266141740${String(n).padStart(2, '0')}`;

test('sem inventário aberto, a contagem é recusada', async () => {
  const p = criarPlanilha();
  await assert.rejects(registrarContagem(p, { id: id(1), codigo: 'MAT-001', linhas: [{ quantidade: 1 }] }), /Nenhum inventário aberto/);
});

test('abre um inventário por vez, encerra e permite abrir o próximo', async () => {
  const p = criarPlanilha();
  await gerirInventario(p, { acao: 'abrir', id: id(2), nome: 'Inventário dezembro' }, 'gestor@x.test');
  assert.equal(p.abas.Inventarios[0][3], 'ABERTO');
  assert.equal(p.abas.Inventarios[0][5], 'gestor@x.test');
  await assert.rejects(gerirInventario(p, { acao: 'abrir', id: id(3), nome: 'Outro' }), /Já existe/);
  assert.deepEqual(await gerirInventario(p, { acao: 'abrir', id: id(2), nome: 'Inventário dezembro' }), { ok: true, id: id(2) }, 'repetir não duplica');
  await gerirInventario(p, { acao: 'encerrar', id: id(2) });
  assert.equal(p.abas.Inventarios[0][3], 'ENCERRADO');
  assert.ok(p.abas.Inventarios[0][4]);
  await gerirInventario(p, { acao: 'abrir', id: id(3), nome: 'Inventário janeiro' });
  assert.equal(p.abas.Inventarios.length, 2);
});

test('contagem grava cada lote com validade, saldo do sistema no momento, operador e conta', async () => {
  const p = criarPlanilha({ operadores: ['Ana Souza'] });
  await gerirInventario(p, { acao: 'abrir', id: id(4), nome: 'Teste' });
  const contagem = { id: id(5), codigo: 'MAT-001', linhas: [
    { quantidade: 30, lote: 'L123', validade: '2027-03-31' }, { quantidade: 8, lote: 'L124', validade: '2027-06-30' },
  ] };
  await assert.rejects(registrarContagem(p, contagem), /quem está contando/);
  const r = await registrarContagem(p, { ...contagem, operador: 'Ana Souza' }, 'almox@x.test');
  assert.equal(r.linhas, 2);
  assert.equal(p.abas.Contagens.length, 2);
  const [primeira] = p.abas.Contagens;
  assert.deepEqual([primeira[2], primeira[4], primeira[7], primeira[8], primeira[9], primeira[10], primeira[11], primeira[12]],
    [id(4), 'MAT-001', 40, 30, 'L123', '2027-03-31', 'Ana Souza', 'almox@x.test']);
  await registrarContagem(p, { ...contagem, operador: 'Ana Souza' });
  assert.equal(p.abas.Contagens.length, 2, 'reenviar a mesma contagem não duplica');
  assert.equal(p.abas.Produtos[0][5], 40, 'contagem não mexe no saldo');
});

test('contagem recusa quantidade negativa, validade inválida e material desconhecido', async () => {
  const p = criarPlanilha();
  await gerirInventario(p, { acao: 'abrir', id: id(6), nome: 'Teste' });
  await assert.rejects(registrarContagem(p, { id: id(7), codigo: 'MAT-001', linhas: [{ quantidade: -1 }] }), /inteiro/);
  await assert.rejects(registrarContagem(p, { id: id(7), codigo: 'MAT-001', linhas: [{ quantidade: 1, validade: '31/12/2027' }] }), /Validade/);
  await assert.rejects(registrarContagem(p, { id: id(7), codigo: 'NAO', linhas: [{ quantidade: 1 }] }), /não cadastrado/);
  await assert.rejects(registrarContagem(p, { id: id(7), codigo: 'MAT-001', linhas: [] }), /lotes/);
  assert.equal(p.abas.Contagens.length, 0);
});

test('permissões: colaborador conta, só a gestão abre e encerra inventário', () => {
  assert.ok(podeExecutar('colaborador', 'contagem'));
  assert.ok(!podeExecutar('colaborador', 'inventario'));
  assert.ok(podeExecutar('gestor', 'inventario'));
});

const c = (contagem, inventario, codigo, sistema, contado, operador, data, lote = '') =>
  ({ contagem, inventario, codigo, descricao: codigo, unidade: 'CX', sistema, contado, operador, data, lote, validade: '' });

test('divergência, acurácia, recontagem e erro por colaborador', () => {
  const base = {
    produtos: [{ codigo: 'A', custo: 10 }, { codigo: 'B', custo: 2 }, { codigo: 'C' }, { codigo: 'D' }],
    contagens: [
      c('k1', 'I1', 'A', 40, 30, 'Ana', '2026-12-07T09:00:00', 'L1'), c('k1', 'I1', 'A', 40, 8, 'Ana', '2026-12-07T09:00:00', 'L2'),
      c('k2', 'I1', 'B', 10, 10, 'Bruno', '2026-12-07T09:05:00'),
      c('k3', 'I1', 'C', 5, 9, 'Ana', '2026-12-07T09:10:00'),
      c('k4', 'I1', 'C', 5, 5, 'Bruno', '2026-12-07T10:00:00'),
    ],
  };
  const m = medirInventario(base, 'I1');
  assert.equal(m.contados, 3);
  assert.equal(m.catalogo, 4);
  assert.equal(m.cobertura, 75);
  const a = m.itens.find(i => i.codigo === 'A');
  assert.deepEqual([a.contado, a.diferenca, a.percentual, a.correto, a.valorDivergencia, a.lotes.length], [38, -2, -5, false, 20, 2]);
  const cItem = m.itens.find(i => i.codigo === 'C');
  assert.deepEqual([cItem.contado, cItem.operador, cItem.contagens, cItem.correto], [5, 'Bruno', 2, true], 'recontagem substitui');
  assert.equal(m.corretos, 2);
  assert.equal(Math.round(m.acuracia), 67);
  assert.equal(Math.round(m.erro), 33);
  assert.equal(m.valorDivergencia, 20);
  assert.deepEqual(m.operadores.map(o => [o.nome, o.contados, o.divergentes]), [['Bruno', 2, 0], ['Ana', 1, 1]]);
  assert.equal(m.itens[0].codigo, 'A', 'maior divergência primeiro');
});

test('material sem saldo no sistema e encontrado na contagem conta como 100% de divergência', () => {
  const m = medirInventario({ produtos: [{ codigo: 'Z' }], contagens: [c('k', 'I', 'Z', 0, 3, 'Ana', '2026-12-07T09:00:00')] }, 'I');
  assert.equal(m.itens[0].percentual, 100);
});

test('série histórica ordena os inventários pela abertura', () => {
  const base = {
    produtos: [{ codigo: 'A' }],
    inventarios: [{ id: 'I2', nome: 'Jan', aberto: '2027-01-05T08:00:00', status: 'ABERTO' },
      { id: 'I1', nome: 'Dez', aberto: '2026-12-05T08:00:00', status: 'ENCERRADO' }],
    contagens: [c('k1', 'I1', 'A', 10, 8, 'Ana', '2026-12-05T09:00:00'), c('k2', 'I2', 'A', 10, 10, 'Ana', '2027-01-05T09:00:00')],
  };
  assert.deepEqual(historicoInventarios(base).map(h => [h.nome, h.acuracia]), [['Dez', 0], ['Jan', 100]]);
});
