// Indicadores do painel: CMD, CMM, cobertura, consumo por setor e leitura da grade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { antes, lerGrade, medir } from '../logistica.js';

const HOJE = '2026-12-07';
const mov = (dia, tipo, codigo, quantidade, setor = 'S1', unidade = 'CX', pedido = dia + codigo + tipo + setor) =>
  ({ pedido, data: dia + 'T10:00:00', tipo, codigo, quantidade, unidade, setor, destino: 'Setor ' + setor, descricao: codigo });
const periodo = { de: antes(HOJE, 29), ate: HOJE };

test('sem referência, o CMD vem das saídas e o CMM é sempre CMD × 30', () => {
  const base = {
    produtos: [{ codigo: 'A', unidade: 'CX', saldo: 30, cmdReferencia: null }],
    movimentos: [mov(antes(HOJE, 29), 'SAIDA', 'A', 30), mov(antes(HOJE, 5), 'ENTRADA', 'A', 99)],
  };
  const [a] = medir(base, periodo, HOJE).estoque;
  assert.equal(a.cmd, 1);
  assert.equal(a.cmm, 30);
  assert.equal(a.cobertura, 30);
  assert.equal(a.origemCmd, 'historico');
});

test('referência numérica tem prioridade no CMD, e o CMM continua estimado', () => {
  const base = {
    produtos: [{ codigo: 'A', unidade: 'CX', saldo: 10, cmdReferencia: 2 }],
    movimentos: [mov(antes(HOJE, 29), 'SAIDA', 'A', 300)],
  };
  const [a] = medir(base, periodo, HOJE).estoque;
  assert.deepEqual([a.cmd, a.cmm, a.cobertura, a.origemCmd], [2, 60, 5, 'referencia']);
});

test('saídas em outra unidade não entram no CMD do material', () => {
  const base = {
    produtos: [{ codigo: 'A', unidade: 'CX', saldo: 10 }],
    movimentos: [mov(antes(HOJE, 29), 'SAIDA', 'A', 30, 'S1', 'UN'), mov(antes(HOJE, 29), 'SAIDA', 'B', 1)],
  };
  const [a] = medir(base, periodo, HOJE).estoque;
  assert.equal(a.cmd, 0);
  assert.equal(a.cobertura, null);
});

test('sem histórico, médias ficam em branco', () => {
  const [a] = medir({ produtos: [{ codigo: 'A', unidade: 'CX', saldo: 10 }], movimentos: [] }, periodo, HOJE).estoque;
  assert.equal(a.cmd, null);
  assert.equal(a.cmm, null);
});

test('consumo por setor conta pedidos pelo código e separa unidades; filtro não muda estoque', () => {
  const base = {
    produtos: [{ codigo: 'A', unidade: 'CX', saldo: 50 }, { codigo: 'B', unidade: 'UN', saldo: 5 }],
    movimentos: [
      mov(HOJE, 'SAIDA', 'A', 2, 'S1', 'CX', 'P1'), mov(HOJE, 'SAIDA', 'B', 3, 'S1', 'UN', 'P1'),
      mov(HOJE, 'SAIDA', 'A', 1, 'S2', 'CX', 'P2'),
    ],
  };
  const todos = medir(base, periodo, HOJE);
  const s1 = todos.setores.find(s => s.codigo === 'S1');
  assert.equal(s1.pedidos, 1);
  assert.deepEqual(new Map(s1.volumes), new Map([['CX', 2], ['UN', 3]]));
  const filtrado = medir(base, { ...periodo, setor: 'S2', referenciaEstoque: periodo }, HOJE);
  assert.deepEqual(filtrado.setores.map(s => s.codigo), ['S2']);
  assert.deepEqual(filtrado.estoque.map(p => p.cmd), todos.estoque.map(p => p.cmd));
});

test('grade aceita ponto e vírgula, tabulação e cabeçalho, e recusa duplicados', () => {
  assert.deepEqual(lerGrade('codigo;quantidade\nMAT-NOVO;0;Material de teste;UN;Sem categoria'),
    [{ codigo: 'MAT-NOVO', quantidade: 0, descricao: 'Material de teste', unidade: 'UN', categoria: 'Sem categoria' }]);
  assert.equal(lerGrade('X\t5').at(0).quantidade, 5);
  assert.throws(() => lerGrade('A;1\nA;2'), /uma vez/);
  assert.throws(() => lerGrade('A;-1'), /inteira/);
});
