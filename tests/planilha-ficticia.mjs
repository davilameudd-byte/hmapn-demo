// Planilha Adão em memória: imita a leitura (values:batchGet) e a gravação (batchUpdate) usadas pela função adao.
const abasPorId = { 101: 'Produtos', 103: 'Pedidos', 104: 'Movimentos' };
const valor = celula => {
  const v = celula.userEnteredValue;
  return 'numberValue' in v ? v.numberValue : v.stringValue;
};

export function criarPlanilha({ produtos, setores, operadores } = {}) {
  const abas = {
    Produtos: structuredClone(produtos ?? [
      ['MAT-001', 'Luva nitrílica M', 'EPI', 'CX', 40, 40],
      ['MAT-002', 'Gaze estéril', 'Curativos', 'CX', 30, 30],
    ]),
    Setores: structuredClone(setores ?? [['SET-02', 'UTI'], ['SET-03', 'Pediatria']]),
    Pedidos: [],
    Movimentos: [],
  };
  if (operadores) abas.Operadores = operadores.map(nome => [nome]);
  let gravacoes = 0;
  return {
    abas,
    get gravacoes() { return gravacoes; },
    async ler(ranges) {
      return ranges.map(range => {
        const nome = range.split('!')[0].replaceAll("'", '');
        if (!(nome in abas)) throw new Error('Falha ao consultar a planilha.');
        return structuredClone(abas[nome]);
      });
    },
    async lerOpcional(range) {
      try { return (await this.ler([range]))[0]; } catch { return []; }
    },
    async garantirAbas(novas) {
      for (const nome of Object.keys(novas)) abas[nome] ??= [];
    },
    async anexar(range, linhas) {
      gravacoes++;
      abas[range.split('!')[0]].push(...structuredClone(linhas));
    },
    async atualizar(range, linhas) {
      gravacoes++;
      const [nome, celula] = range.split('!');
      const [, coluna, linha] = /^([A-Z])(\d+)/.exec(celula);
      if (linha === '1') return;
      const destino = abas[nome][Number(linha) - 2];
      linhas[0].forEach((v, i) => { destino[coluna.charCodeAt(0) - 65 + i] = v; });
    },
    async gravar(requests) {
      gravacoes++;
      for (const r of requests) {
        if (r.updateCells) {
          const { rowIndex, columnIndex } = r.updateCells.start;
          abas.Produtos[rowIndex - 1][columnIndex] = valor(r.updateCells.rows[0].values[0]);
        } else {
          const aba = abas[abasPorId[r.appendCells.sheetId]];
          for (const row of r.appendCells.rows) aba.push(row.values.map(valor));
        }
      }
    },
  };
}
