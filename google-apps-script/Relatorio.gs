const DIA_MS = 86400000;
const EPOCA_PLANILHA = 25569;

function consultarIndicadores(filtros) {
  const inicio = dataFiltro_(filtros.de);
  const fim = dataFiltro_(filtros.ate);
  if (inicio > fim) throw new Error('A data inicial deve vir antes da data final.');
  const setor = typeof filtros.setor === 'string' ? filtros.setor : '';
  const { valueRanges } = Sheets.Spreadsheets.Values.batchGet(baseId_(), {
    ranges: ['Produtos!A2:F', 'Setores!A2:B', 'Movimentos!B2:O'],
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const produtos = (valueRanges[0].values || [])
    .filter(linha => linha[0])
    .map(([codigo, nome, categoria, unidade, , saldo]) => [codigo, nome, categoria, unidade, saldo]);
  const setores = (valueRanges[1].values || []).filter(linha => linha[0]);
  if (setor && !setores.some(([codigo]) => codigo === setor)) {
    throw new Error('Escolha um setor cadastrado.');
  }
  const resumo = resumirMovimentos_(valueRanges[2].values || [], inicio, fim, setor);
  return { produtos, setores, resumo, atualizado: new Date().toISOString() };
}

function dataFiltro_(texto) {
  if (typeof texto === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    const data = new Date(texto + 'T00:00:00Z');
    if (Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === texto) {
      return data.getTime() / DIA_MS + EPOCA_PLANILHA;
    }
  }
  throw new Error('Informe uma data inicial e uma data final válidas.');
}

function resumirMovimentos_(linhas, inicio, fim, setorFiltro) {
  const pedidos = new Set();
  const produtos = new Map();
  const setores = new Map();
  const setoresDia = new Map();
  const volumes = new Map();
  const serie = new Map();
  const recentes = [];
  const porMes = fim - inicio >= 31;
  let itens = 0;
  let entradas = 0;
  let saidas = 0;
  for (let i = linhas.length - 1; i >= 0; i--) {
    const [id, data, tipo, setor, destino, codigo, nome, categoria, unidade, quantidade, , , saldo] = linhas[i];
    if (!id || typeof data !== 'number' || data < inicio || data >= fim + 1 ||
        (tipo !== 'ENTRADA' && tipo !== 'SAIDA') ||
        (setorFiltro && (tipo !== 'SAIDA' || setor !== setorFiltro))) continue;
    const saida = tipo === 'SAIDA';
    const dia = new Date(Math.floor(data - EPOCA_PLANILHA) * DIA_MS).toISOString().slice(0, 10);
    const periodo = porMes ? dia.slice(0, 7) : dia;
    if (!volumes.has(unidade)) volumes.set(unidade, [unidade, 0, 0]);
    volumes.get(unidade)[saida ? 2 : 1] += quantidade;
    const pedidoNovo = !pedidos.has(id);
    if (pedidoNovo) {
      pedidos.add(id);
      if (!serie.has(periodo)) serie.set(periodo, [periodo, 0, 0]);
      serie.get(periodo)[saida ? 2 : 1]++;
      if (saida) saidas++;
      else entradas++;
    }
    if (saida) {
      acumularSetor_(setores, setor, destino, unidade, quantidade, pedidoNovo);
      if (Math.floor(data) === fim) acumularSetor_(setoresDia, setor, destino, unidade, quantidade, pedidoNovo);
      if (!produtos.has(codigo)) produtos.set(codigo, [nome, categoria, 0, new Map()]);
      const produto = produtos.get(codigo);
      produto[2]++;
      produto[3].set(unidade, (produto[3].get(unidade) || 0) + quantidade);
    }
    if (recentes.length < 15) {
      recentes.push([data, tipo, destino || '', nome, categoria, quantidade, unidade, saldo]);
    }
    itens++;
  }
  return {
    entradas, saidas, itens, porMes,
    volumes: [...volumes.values()].sort((a, b) => a[0].localeCompare(b[0])),
    serie: [...serie.values()].sort((a, b) => a[0].localeCompare(b[0])),
    setores: listarSetores_(setores), setoresDia: listarSetores_(setoresDia),
    produtos: [...produtos.values()].sort((a, b) => b[2] - a[2] || a[0].localeCompare(b[0], 'pt-BR'))
      .slice(0, 10).map(([nome, categoria, pedidos, quantidades]) => [nome, categoria, pedidos, [...quantidades]]),
    recentes
  };
}

function acumularSetor_(mapa, codigo, nome, unidade, quantidade, pedidoNovo) {
  if (!mapa.has(codigo)) mapa.set(codigo, { nome, pedidos: 0, linhas: 0, volume: new Map() });
  const setor = mapa.get(codigo);
  if (pedidoNovo) setor.pedidos++;
  setor.linhas++;
  setor.volume.set(unidade, (setor.volume.get(unidade) || 0) + quantidade);
}

function listarSetores_(mapa) {
  return [...mapa.values()].sort((a, b) => b.pedidos - a.pedidos || a.nome.localeCompare(b.nome, 'pt-BR'))
    .map(({nome, pedidos, linhas, volume}) => [nome, pedidos, linhas, [...volume].sort(([a], [b]) => a.localeCompare(b))]);
}
