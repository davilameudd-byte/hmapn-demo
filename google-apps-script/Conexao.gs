function paginaConexao_(chave) {
  if (!/^[0-9a-f]{32}$/.test(chave)) throw new Error('Abra a conexão a partir do HMAPN.');
  const pagina = HtmlService.createTemplateFromFile('AutorizarGitHub');
  pagina.chave = chave;
  return pagina.evaluate().setTitle('Conexão Google · HMAPN').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function executarNoGitHub(acao, dados) {
  switch (acao) {
    case 'base':
      return baseGitHub_();
    case 'pedido':
      return registrarPedido(dados);
    case 'grade':
      return importarGradeGitHub_(dados);
    default:
      throw new Error('Operação desconhecida.');
  }
}

function baseGitHub_() {
  const { valueRanges } = Sheets.Spreadsheets.Values.batchGet(baseId_(), {
    ranges: ['Produtos!A2:F', 'Setores!A2:B', 'Movimentos!A2:O', "'Referência de consumo'!A2:H"],
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const referencias = new Map((valueRanges[3].values || []).map(r => [
    String(r[0]), { unidade: r[2], cmd: r[3], cmm: r[4], custo: r[7] }
  ]));
  const produtos = (valueRanges[0].values || []).filter(r => r[0])
    .map(([codigo, descricao, categoria, unidade, inicial, saldo]) => {
      const ref = referencias.get(String(codigo));
      const valida = ref && ref.unidade === unidade;
      return { codigo, descricao, categoria, unidade, inicial, saldo,
        custo: valida && Number.isFinite(ref.custo) ? ref.custo : null,
        cmdReferencia: valida && Number.isFinite(ref.cmd) ? ref.cmd : null,
        cmmReferencia: valida && Number.isFinite(ref.cmm) ? ref.cmm : null };
    });
  const setores = (valueRanges[1].values || []).filter(r => r[0]).map(([codigo, nome]) => ({ codigo, nome }));
  const movimentos = (valueRanges[2].values || []).filter(r => r[0])
    .map(([id, pedido, data, tipo, setor, destino, codigo, descricao, categoria, unidade, quantidade, , , saldo]) =>
      ({ id, pedido, data: new Date(Math.round((data - 25569) * 86400000)).toISOString().slice(0, 19),
        tipo, setor: setor || '', destino: destino || '', codigo, descricao, categoria, unidade, quantidade, saldo }));
  return { produtos, setores, movimentos, atualizado: new Date().toISOString() };
}

function importarGradeGitHub_(itens) {
  if (!Array.isArray(itens) || !itens.length || itens.length > 2000) throw new Error('Envie entre 1 e 2.000 materiais.');
  const limpo = new Map();
  for (const item of itens) {
    const codigo = typeof item?.codigo === 'string' ? item.codigo.trim() : '';
    if (!codigo || codigo.length > 64 || limpo.has(codigo) ||
        !Number.isSafeInteger(item.quantidade) || item.quantidade < 0) {
      throw new Error('Confira os códigos, os saldos inteiros e os itens duplicados na grade.');
    }
    const descricao = String(item.descricao || codigo).trim();
    const categoria = String(item.categoria || 'Sem categoria').trim();
    const unidade = String(item.unidade || 'SEM_UNIDADE').trim().toUpperCase();
    if (![descricao, categoria, unidade].every(v => v && v.length <= 256)) throw new Error('A grade tem campos inválidos.');
    limpo.set(codigo, [codigo, descricao, categoria, unidade, item.quantidade, item.quantidade]);
  }
  return comTrava_(() => {
    const id = baseId_();
    const atuais = Sheets.Spreadsheets.Values.get(id, 'Produtos!A2:F', { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
    const existentes = new Map(atuais.filter(r => r[0]).map(r => [String(r[0]), r]));
    const novas = [];
    for (const [codigo, linha] of limpo) {
      const anterior = existentes.get(codigo);
      if (!anterior) novas.push(linha);
      else if (linha.slice(0, 5).some((valor, i) => valor !== anterior[i])) {
        throw new Error('O código ' + codigo + ' já está cadastrado com dados diferentes. A grade não foi aplicada.');
      }
    }
    if (novas.length) Sheets.Spreadsheets.batchUpdate({ requests: [{
      appendCells: { sheetId: ABAS.Produtos.id, rows: novas.map(celulas_), fields: 'userEnteredValue' }
    }] }, id);
    return { novos: novas.length };
  });
}
