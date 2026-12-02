const FUSO = 'America/Sao_Paulo';
const BASE = 'HMAPN_PLANILHA';
const ABAS = {
  Produtos: {
    id: 101,
    colunas: ['codigo', 'descricao', 'categoria', 'unidade', 'saldo_inicial', 'saldo_atual'],
    dados: [
      ['MAT-001', 'Luva nitrílica M', 'EPI', 'CX', 40, 40],
      ['MAT-002', 'Máscara cirúrgica', 'EPI', 'CX', 30, 30],
      ['MAT-003', 'Gaze estéril 7,5 × 7,5 cm', 'Curativos', 'PCT', 150, 150],
      ['MAT-004', 'Atadura de crepom 10 cm', 'Curativos', 'UN', 80, 80],
      ['MAT-005', 'Seringa 10 mL', 'Descartáveis', 'UN', 200, 200],
      ['MAT-006', 'Coletor perfurocortante 13 L', 'Resíduos', 'UN', 20, 20],
      ['MAT-007', 'Papel toalha interfolhado', 'Higiene', 'PCT', 60, 60],
      ['MAT-008', 'Álcool 70% 1 L', 'Higiene', 'FR', 25, 25]
    ]
  },
  Setores: {
    id: 102,
    colunas: ['codigo_setor', 'setor'],
    dados: [
      ['SET-01', 'Emergência'], ['SET-02', 'UTI'], ['SET-03', 'Centro Cirúrgico'],
      ['SET-04', 'Enfermaria'], ['SET-05', 'Ambulatório']
    ]
  },
  Pedidos: {
    id: 103,
    colunas: ['pedido_id', 'data_hora', 'tipo', 'codigo_setor', 'setor', 'itens_distintos', 'data_hora_utc', 'assinatura'],
    dados: []
  },
  Movimentos: {
    id: 104,
    colunas: ['movimento_id', 'pedido_id', 'data_hora', 'tipo', 'codigo_setor', 'setor',
      'codigo_produto', 'descricao', 'categoria', 'unidade', 'quantidade',
      'variacao_saldo', 'saldo_anterior', 'saldo_posterior', 'data_hora_utc'],
    dados: []
  }
};

function configurarHmapn() {
  return comTrava_(() => {
    const props = PropertiesService.getScriptProperties();
    let id = props.getProperty(BASE);
    if (!id) {
      const nova = Sheets.Spreadsheets.create({
        properties: { title: 'HMAPN | Controle de materiais — Piloto', locale: 'pt_BR', timeZone: FUSO },
        sheets: [{ properties: { sheetId: 100, title: 'Instalação' } }]
      }, { fields: 'spreadsheetId' });
      id = nova.spreadsheetId;
      props.setProperty(BASE, id);
    }
    const { sheets: abas } = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(sheetId,title))' });
    const pronto = Object.entries(ABAS).every(([nome, aba]) =>
      abas.some(({ properties }) => properties.title === nome && properties.sheetId === aba.id));
    if (!pronto) {
      if (abas.length !== 1 || abas[0].properties.sheetId !== 100 ||
          (Sheets.Spreadsheets.Values.get(id, "'Instalação'!A:Z").values || []).length) {
        throw new Error('A planilha de instalação tem dados inesperados. Confira antes de continuar.');
      }
      const requests = [
        { updateSpreadsheetProperties: {
          properties: { locale: 'pt_BR', timeZone: FUSO }, fields: 'locale,timeZone'
        } }
      ];
      for (const [nome, aba] of Object.entries(ABAS)) {
        const range = { sheetId: aba.id };
        requests.push(
          { addSheet: { properties: {
            sheetId: aba.id, title: nome, gridProperties: {
              frozenRowCount: 1, columnCount: aba.colunas.length, rowCount: 1000
            }
          } } },
          { updateCells: {
            start: { ...range, rowIndex: 0, columnIndex: 0 },
            rows: [aba.colunas, ...aba.dados].map(celulas_), fields: 'userEnteredValue'
          } },
          { repeatCell: {
            range: { ...range, startRowIndex: 0, endRowIndex: 1 },
            cell: { userEnteredFormat: {
              backgroundColor: { red: 0.055, green: 0.18, blue: 0.23 },
              textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }
            } }, fields: 'userEnteredFormat'
          } },
          { updateDimensionProperties: {
            range: { ...range, dimension: 'COLUMNS', startIndex: 0, endIndex: aba.colunas.length },
            properties: { pixelSize: 155 }, fields: 'pixelSize'
          } },
          { addProtectedRange: { protectedRange: {
            range, description: 'Gravação pelo controle HMAPN', warningOnly: false,
            editors: { domainUsersCanEdit: false }
          } } }
        );
        if (nome === 'Produtos' || nome === 'Movimentos') {
          const descricao = nome === 'Produtos' ? 1 : 7;
          requests.push({ updateDimensionProperties: {
            range: { ...range, dimension: 'COLUMNS', startIndex: descricao, endIndex: descricao + 1 },
            properties: { pixelSize: 265 }, fields: 'pixelSize'
          } });
        }
      }
      requests.push({ deleteSheet: { sheetId: 100 } });
      Sheets.Spreadsheets.batchUpdate({ requests }, id);
    }
    props.setProperty('HMAPN_PRONTO', '1');
    console.log('Planilha HMAPN: https://docs.google.com/spreadsheets/d/' + id + '/edit');
  });
}

function doGet(evento) {
  baseId_();
  if (evento?.parameter?.pagina === 'conectar') return paginaConexao_(evento.parameter.chave);
  const indicadores = evento?.parameter?.pagina === 'indicadores';
  const pagina = HtmlService.createTemplateFromFile(indicadores ? 'Indicadores' : 'Painel');
  pagina.appUrl = ScriptApp.getService().getUrl();
  return pagina.evaluate()
    .setTitle(indicadores ? 'HMAPN | Indicadores logísticos' : 'HMAPN | Controle de materiais')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function carregarPainel() {
  return comTrava_(() => {
    const { produtos, setores } = cadastro_(baseId_());
    return {
      produtos: [...produtos.values()].map(({ linha, ...produto }) => produto),
      setores: [...setores].map(([codigo, nome]) => ({ codigo, nome }))
    };
  });
}

function registrarPedido(entrada) {
  try {
    const pedido = normalizarPedido_(entrada);
    return comTrava_(() => {
      const id = baseId_();
      const anteriores = Sheets.Spreadsheets.Values.get(id, 'Pedidos!A2:A').values || [];
      const indiceAnterior = anteriores.findIndex(([pedidoId]) => pedidoId === pedido.id);
      if (indiceAnterior >= 0) {
        const linha = indiceAnterior + 2;
        const [registro] = Sheets.Spreadsheets.Values.get(id, 'Pedidos!A' + linha + ':H' + linha,
          { valueRenderOption: 'UNFORMATTED_VALUE' }).values;
        if (registro[7] !== pedido.assinatura) rejeitar_('Este código já foi usado em outro pedido.');
        return { ok: true, id: pedido.id, itens: registro[5] };
      }
      const { produtos, setores } = cadastro_(id);
      const setor = pedido.tipo === 'SAIDA' ? setores.get(pedido.setor) : '';
      if (pedido.tipo === 'SAIDA' && !setor) rejeitar_('Selecione um setor cadastrado.');
      const agora = new Date();
      const dataUtc = agora.toISOString();
      const dataLocal = Utilities.formatDate(agora, FUSO, "yyyy-MM-dd'T'HH:mm:ss");
      const serial = Date.parse(dataLocal + 'Z') / 86400000 + 25569;
      const movimentos = [];
      const requests = pedido.itens.map(([codigo, quantidade], indice) => {
        const produto = produtos.get(codigo);
        if (!produto) rejeitar_('Produto não cadastrado: ' + codigo);
        const variacao = pedido.tipo === 'SAIDA' ? -quantidade : quantidade;
        const saldo = produto.saldo + variacao;
        if (saldo < 0) rejeitar_('Estoque insuficiente para ' + produto.descricao + '. Disponível: ' + produto.saldo + ' ' + produto.unidade + '.');
        if (!Number.isSafeInteger(saldo)) rejeitar_('Saldo acima do limite numérico.');
        movimentos.push([pedido.id + '-' + (indice + 1), pedido.id, serial, pedido.tipo,
          pedido.setor, setor, codigo, produto.descricao, produto.categoria, produto.unidade,
          quantidade, variacao, produto.saldo, saldo, dataUtc]);
        return { updateCells: {
          start: { sheetId: ABAS.Produtos.id, rowIndex: produto.linha, columnIndex: 5 },
          rows: [celulas_([saldo])], fields: 'userEnteredValue'
        } };
      });
      requests.push(
        anexar_('Pedidos', [[pedido.id, serial, pedido.tipo, pedido.setor, setor,
          movimentos.length, dataUtc, pedido.assinatura]], 1),
        anexar_('Movimentos', movimentos, 2)
      );
      Sheets.Spreadsheets.batchUpdate({ requests }, id);
      return { ok: true, id: pedido.id, itens: movimentos.length };
    });
  } catch (erro) {
    if (erro.name === 'PedidoInvalido') return { ok: false, mensagem: erro.message };
    console.error(erro);
    throw new Error('Falha ao confirmar o pedido. Tente enviar o mesmo pedido novamente.');
  }
}

function normalizarPedido_(entrada) {
  if (!entrada || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(entrada.id) ||
      !['ENTRADA', 'SAIDA'].includes(entrada.tipo) ||
      !Array.isArray(entrada.itens) || entrada.itens.length < 1 || entrada.itens.length > 200) {
    rejeitar_('Pedido inválido. Inclua entre 1 e 200 itens.');
  }
  const setor = entrada.tipo === 'SAIDA' ? String(entrada.setor || '') : '';
  const totais = new Map();
  for (const item of entrada.itens) {
    if (!item || typeof item.codigo !== 'string' || !item.codigo.trim() ||
        !Number.isSafeInteger(item.quantidade) || item.quantidade <= 0) {
      rejeitar_('Informe uma quantidade inteira e positiva para cada produto.');
    }
    const total = (totais.get(item.codigo) || 0) + item.quantidade;
    if (!Number.isSafeInteger(total)) rejeitar_('Quantidade acima do limite numérico.');
    totais.set(item.codigo, total);
  }
  const itens = [...totais].sort(([a], [b]) => a.localeCompare(b));
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([entrada.tipo, setor, itens]), Utilities.Charset.UTF_8);
  return { id: entrada.id, tipo: entrada.tipo, setor, itens, assinatura: Utilities.base64EncodeWebSafe(bytes) };
}

function cadastro_(id) {
  const { valueRanges } = Sheets.Spreadsheets.Values.batchGet(id, {
    ranges: ['Produtos!A2:F', 'Setores!A2:B'], valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const produtos = new Map();
  (valueRanges[0].values || []).forEach(([codigo, descricao, categoria, unidade, , saldo], indice) => {
    if (!codigo && !descricao && !categoria && !unidade && saldo === undefined) return;
    if (typeof codigo !== 'string' || !codigo || produtos.has(codigo) || !descricao ||
        !categoria || !unidade || !Number.isSafeInteger(saldo) || saldo < 0) {
      throw new Error('Cadastro inválido em Produtos, linha ' + (indice + 2));
    }
    produtos.set(codigo, { codigo, descricao, categoria, unidade, saldo, linha: indice + 1 });
  });
  const setores = new Map();
  (valueRanges[1].values || []).forEach(([codigo, nome], indice) => {
    if (!codigo && !nome) return;
    if (typeof codigo !== 'string' || !codigo || !nome || setores.has(codigo)) {
      throw new Error('Cadastro inválido em Setores, linha ' + (indice + 2));
    }
    setores.set(codigo, nome);
  });
  return { produtos, setores };
}

function baseId_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('HMAPN_PRONTO') !== '1') throw new Error('Execute configurarHmapn no editor.');
  return props.getProperty(BASE);
}

function comTrava_(rotina) {
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    return rotina();
  } finally {
    trava.releaseLock();
  }
}

function rejeitar_(mensagem) {
  const erro = new Error(mensagem);
  erro.name = 'PedidoInvalido';
  throw erro;
}

function celulas_(linha) {
  return { values: linha.map(valor => ({ userEnteredValue:
    typeof valor === 'number' ? { numberValue: valor } : { stringValue: String(valor) }
  })) };
}

function anexar_(aba, linhas, colunaData) {
  const rows = linhas.map(linha => {
    const row = celulas_(linha);
    row.values[colunaData].userEnteredFormat = {
      numberFormat: { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm:ss' }
    };
    return row;
  });
  return { appendCells: { sheetId: ABAS[aba].id, rows, fields: 'userEnteredValue,userEnteredFormat.numberFormat' } };
}
