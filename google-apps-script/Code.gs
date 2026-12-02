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
  if (Object.prototype.hasOwnProperty.call(evento?.parameter || {}, 'cod') || evento?.parameter?.pagina === 'ficha') {
    return fichaMaterial_(String(evento.parameter.cod || '').trim());
  }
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
function fichaMaterial_(codigo) {
  const base = baseGitHub_();
  const item = base.produtos.find(p => String(p.codigo) === codigo);
  const escapar = valor => String(valor ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const titulo = item ? item.descricao : 'Material não encontrado';
  const fmt = n => n == null ? '—' : Number(n).toLocaleString('pt-BR', {maximumFractionDigits:2});
  let conteudo = '<p>Confira o código impresso na etiqueta.</p>';
  if (item) {
    const hoje = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
    const dia = d => Date.parse(d.slice(0,10)+'T00:00:00Z') / 86400000;
    const fim = dia(hoje);
    let inicio = Infinity, total = 0, ultima = null;
    for (const m of base.movimentos) {
      const data = dia(m.data);
      if (data > fim) continue;
      inicio = Math.min(inicio,data);
      if (String(m.codigo) !== codigo || m.tipo !== 'SAIDA') continue;
      if (!ultima || m.data > ultima.data) ultima = m;
      if (data >= fim-29 && m.unidade === item.unidade) total += m.quantidade;
    }
    const dias = Math.max(0,fim-Math.max(inicio,fim-29)+1);
    const cmd = dias ? total/dias : null;
    const un = escapar(item.unidade);
    const bloco = (nome,valor,legenda) => '<article><span>'+nome+'</span><strong>'+fmt(valor)+'</strong><small>'+legenda+'</small></article>';
    const foto = fotoFicha_(codigo);
    const quando = ultima ? ultima.data.slice(0,10).split('-').reverse().join('/')+' às '+ultima.data.slice(11,16) : '';
    conteudo = (foto ? '<img alt="Foto do material" src="'+foto+'">' : '') +
      '<section class="grade">'+bloco('Saldo atual',item.saldo,un)+bloco('Cobertura',cmd>0?item.saldo/cmd:null,'dias de estoque')+
      bloco('Consumo diário',cmd,'CMD · '+un+'/dia')+bloco('Consumo mensal',cmd==null?null:cmd*30,'CMM estimado · '+un+'/30 dias')+
      '</section><section class="saida"><span>Última saída</span><h2>'+(ultima?fmt(ultima.quantidade)+' '+escapar(ultima.unidade)+' · '+escapar(ultima.destino):'Sem saída registrada')+
      '</h2><p>'+quando+'</p></section><footer>Médias calculadas sobre '+fmt(dias)+' dias observados na janela de 30 dias. Consulta às '+Utilities.formatDate(new Date(),FUSO,'HH:mm')+'.</footer>';
  }
  const css = '*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#071b2e;color:#eff8ff;font:16px/1.45 system-ui,sans-serif}header{background:#0c2840;border-bottom:1px solid #39566a;padding:14px max(16px,calc((100vw - 620px)/2));font-weight:700;letter-spacing:.08em}header b{color:#80ead6}main{max-width:650px;margin:auto;padding:22px 16px 36px}.hero{padding:22px 18px;border-radius:16px;background:linear-gradient(105deg,#08223af5,#102e4799),url(https://davilameudd-byte.github.io/hmapn-demo/assets/fundo-hospitalar.png) center/cover}.hero span{color:#8ee5d3;font-weight:650}.hero p{color:#dce8f3}h1{font-size:clamp(24px,6vw,36px);line-height:1.15;margin:8px 0;overflow-wrap:anywhere}.grade{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}article,.saida{background:linear-gradient(145deg,#173c58,#102b43);border:1px solid #385a71;border-radius:13px;padding:14px;overflow-wrap:anywhere}article strong{display:block;font-size:clamp(26px,7vw,38px);line-height:1.2;color:#a6f3de}article span,.saida span{font-weight:650}small,p,footer{color:#bed2df}p,h2{margin:5px 0}h2{font-size:20px}footer{font-size:13px;margin-top:16px}img{display:block;margin:14px auto;max-width:100%;height:140px;object-fit:contain}';
  const html = '<!doctype html><html lang="pt-BR"><head><style>'+css+'</style></head><body><header><b>+</b> HMAPN</header><main><div class="hero"><span>Ficha do material</span><h1>'+escapar(titulo)+'</h1><p>'+escapar(codigo)+(item?' · '+escapar(item.categoria):'')+'</p></div>'+conteudo+'</main></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('HMAPN | Ficha do material').addMetaTag('viewport','width=device-width, initial-scale=1');
}

function fotoFicha_(codigo) {
  const fotos = {
  "01.43.076.1": "01.43.076.1.jfif",
  "01.44.022.3": "01.44.022.3.jpeg",
  "01.44.028.2": "01.44.028.2.jpeg",
  "02.01.001.1": "02.01.001.1.png",
  "02.01.002.1": "02.01.002.1.jpeg",
  "02.01.003.1": "02.01.003.1.jpeg",
  "02.01.004.1": "02.01.004.1.jpeg",
  "02.01.005.1": "02.01.005.1.jpeg",
  "02.01.018.1": "02.01.018.1.png",
  "02.02.001.1": "02.02.001.1.jpeg",
  "02.02.002.1": "02.02.002.1.jpeg",
  "02.02.003.1": "02.02.003.1.jpeg",
  "02.02.004.1": "02.02.004.1.jpeg",
  "02.02.005.1": "02.02.005.1.jpeg",
  "02.02.006.1": "02.02.006.1.jpeg",
  "02.02.007.1": "02.02.007.1.png",
  "02.02.008.1": "02.02.008.1.jpeg",
  "02.02.009.1": "02.02.009.1.jpeg",
  "02.02.010.1": "02.02.010.1.jpeg",
  "02.02.011.1": "02.02.011.1.jpeg",
  "02.02.012.1": "02.02.012.1.jpeg",
  "02.02.013.1": "02.02.013.1.jpeg",
  "02.02.014.1": "02.02.014.1.jpeg",
  "02.02.015.1": "02.02.015.1.jpeg",
  "02.02.016.1": "02.02.016.1.jpeg",
  "02.02.017.1": "02.02.017.1.jpeg",
  "02.02.018.1": "02.02.018.1.jpeg",
  "02.02.019.1": "02.02.019.1.jpeg",
  "02.02.020.1": "02.02.020.1.jpeg",
  "02.02.021.1": "02.02.021.1.jpeg",
  "02.02.022.1": "02.02.022.1.jpeg",
  "02.02.023.1": "02.02.023.1.jpeg",
  "02.02.024.1": "02.02.024.1.jpeg",
  "02.02.025.1": "02.02.025.1.jpeg",
  "02.02.026.1": "02.02.026.1.jpeg",
  "02.02.027.1": "02.02.027.1.jpeg",
  "02.02.028.2": "02.02.028.2.jpeg",
  "02.02.029.1": "02.02.029.1.png",
  "02.02.030.1": "02.02.030.1.png",
  "02.02.032.1": "02.02.032.1.png",
  "02.02.035.1": "02.02.035.1.jpeg",
  "02.02.036.1": "02.02.036.1.jpeg",
  "02.02.038.1": "02.02.038.1.jpeg",
  "02.02.040.1": "02.02.040.1.jpeg",
  "02.02.048.1": "02.02.048.1.png",
  "02.02.050.1": "02.02.050.1.png",
  "02.02.064.1": "02.02.064.1.jpeg",
  "02.02.065.1": "02.02.065.1.png",
  "02.02.067.1": "02.02.067.1.jpeg",
  "02.02.071.1": "02.02.071.1.png",
  "02.02.077.2": "02.02.077.2.jpeg",
  "02.02.083.1": "02.02.083.1.jpeg",
  "02.02.087.1": "02.02.087.1.jpeg",
  "02.02.090.1": "02.02.090.1.jpeg",
  "02.02.091.1": "02.02.091.1.jpeg",
  "02.02.101.1": "02.02.101.1.png",
  "02.02.103.1": "02.02.103.1.png",
  "02.02.140.1": "02.02.140.1.png",
  "02.02.252.1": "02.02.252.1.jpeg",
  "02.02.253.1": "02.02.253.1.png",
  "02.02.254.1": "02.02.254.1.png",
  "02.02.256.1": "02.02.256.1.jpeg",
  "02.02.257.1": "02.02.257.1.png",
  "02.02.258.1": "02.02.258.1.png",
  "02.02.259.1": "02.02.259.1.jpeg",
  "02.02.273.1": "02.02.273.1.jpeg",
  "02.02.274.1": "02.02.274.1.jpeg",
  "02.02.275.1": "02.02.275.1.jpeg",
  "02.03.001.1": "02.03.001.1.jpeg",
  "02.03.002.1": "02.03.002.1.jpeg",
  "02.03.004.1": "02.03.004.1.jpeg",
  "02.03.005.1": "02.03.005.1.jpeg",
  "02.03.006.1": "02.03.006.1.jpeg",
  "02.03.007.1": "02.03.007.1.jpeg",
  "02.03.008.1": "02.03.008.1.jpeg",
  "02.03.009.1": "02.03.009.1.jpeg",
  "02.03.010.1": "02.03.010.1.jpeg",
  "02.03.011.1": "02.03.011.1.jpeg",
  "02.03.012.1": "02.03.012.1.jpeg",
  "02.03.013.1": "02.03.013.1.jpeg",
  "02.03.014.1": "02.03.014.1.jpeg",
  "02.03.015.1": "02.03.015.1.jpeg",
  "02.03.016.1": "02.03.016.1.png",
  "02.03.017.1": "02.03.017.1.jpeg",
  "02.03.018.1": "02.03.018.1.jpeg",
  "02.03.020.1": "02.03.020.1.jpeg",
  "02.03.021.1": "02.03.021.1.jpeg",
  "02.03.022.1": "02.03.022.1.jpeg",
  "02.03.023.1": "02.03.023.1.jpeg",
  "02.03.024.1": "02.03.024.1.jpeg",
  "02.03.036.1": "02.03.036.1.jpeg",
  "02.03.037.1": "02.03.037.1.jpeg",
  "02.03.038.1": "02.03.038.1.jpeg",
  "02.03.057.1": "02.03.057.1.jpeg",
  "02.04.001.1": "02.04.001.1.jpeg",
  "02.04.002.1": "02.04.002.1.jpeg",
  "02.04.004.1": "02.04.004.1.jpeg",
  "02.04.005.1": "02.04.005.1.jpeg",
  "02.04.006.1": "02.04.006.1.jpeg",
  "02.04.007.1": "02.04.007.1.jpeg",
  "02.04.008.1": "02.04.008.1.jpeg",
  "02.04.009.1": "02.04.009.1.jpeg",
  "02.04.010.1": "02.04.010.1.jpeg",
  "02.04.011.1": "02.04.011.1.jpeg",
  "02.04.012.1": "02.04.012.1.jpeg",
  "02.04.013.1": "02.04.013.1.jpeg",
  "02.06.001.1": "02.06.001.1.jpeg",
  "02.06.002.1": "02.06.002.1.png",
  "02.06.003.1": "02.06.003.1.png",
  "02.06.004.1": "02.06.004.1.jpeg",
  "02.06.005.1": "02.06.005.1.png",
  "02.06.007.1": "02.06.007.1.png",
  "02.06.009.1": "02.06.009.1.png",
  "02.06.010.1": "02.06.010.1.png",
  "02.06.027.1": "02.06.027.1.jpeg",
  "02.06.029.1": "02.06.029.1.png",
  "02.06.036.1": "02.06.036.1.png",
  "02.06.037.1": "02.06.037.1.png",
  "02.06.038.1": "02.06.038.1.png",
  "02.06.039.1": "02.06.039.1.png",
  "02.06.044.1": "02.06.044.1.png",
  "02.06.045.1": "02.06.045.1.png",
  "02.06.046.1": "02.06.046.1.png",
  "02.06.047.1": "02.06.047.1.png",
  "02.06.051.1": "02.06.051.1.png",
  "02.06.052.1": "02.06.052.1.png",
  "02.06.053.1": "02.06.053.1.png",
  "02.06.054.1": "02.06.054.1.png",
  "02.06.055.1": "02.06.055.1.png",
  "02.06.058.1": "02.06.058.1.jpeg",
  "02.06.059.1": "02.06.059.1.jpeg",
  "02.06.082.1": "02.06.082.1.png",
  "02.07.001.1": "02.07.001.1.jpeg",
  "02.07.002.1": "02.07.002.1.jpeg",
  "02.07.003.1": "02.07.003.1.jpeg",
  "02.07.004.1": "02.07.004.1.jpeg",
  "02.08.001.1": "02.08.001.1.jpeg",
  "02.08.008.1": "02.08.008.1.jpeg",
  "02.08.009.1": "02.08.009.1.jpeg",
  "02.08.012.1": "02.08.012.1.jpeg",
  "02.08.030.1": "02.08.030.1.jpeg",
  "02.08.034.1": "02.08.034.1.jpeg",
  "02.08.036.1": "02.08.036.1.jpeg",
  "02.08.037.1": "02.08.037.1.jpeg",
  "02.08.040.3": "02.08.040.3.png",
  "02.09.001.1": "02.09.001.1.jpeg",
  "02.09.003.1": "02.09.003.1.jpeg",
  "02.09.004.1": "02.09.004.1.jpeg",
  "02.09.007.1": "02.09.007.1.jpeg",
  "02.09.008.1": "02.09.008.1.jpeg",
  "02.09.009.1": "02.09.009.1.jpeg",
  "02.09.010.1": "02.09.010.1.jpeg",
  "02.09.011.1": "02.09.011.1.jpeg",
  "02.09.012.1": "02.09.012.1.jpeg",
  "02.09.018.1": "02.09.018.1.jpeg",
  "02.09.024.1": "02.09.024.1.jpeg",
  "02.09.037.1": "02.09.037.1.jpeg",
  "02.09.077.1": "02.09.077.1.jpeg",
  "02.09.078.1": "02.09.078.1.png",
  "02.09.079.1": "02.09.079.1.jpeg",
  "02.09.081.1": "02.09.081.1.png",
  "02.09.082.1": "02.09.082.1.png",
  "02.09.083.1": "02.09.083.1.jpeg",
  "02.09.084.1": "02.09.084.1.jpeg",
  "02.09.085.1": "02.09.085.1.jpeg",
  "02.09.086.1": "02.09.086.1.jpeg",
  "02.10.003.1": "02.10.003.1.png",
  "02.10.004.1": "02.10.004.1.png",
  "02.10.005.1": "02.10.005.1.png",
  "02.10.008.1": "02.10.008.1.jpeg",
  "02.10.009.1": "02.10.009.1.jpeg",
  "02.10.012.1": "02.10.012.1.jpeg",
  "02.10.013.1": "02.10.013.1.jpeg",
  "02.10.014.1": "02.10.014.1.jpeg",
  "02.10.015.1": "02.10.015.1.jpeg",
  "02.10.017.1": "02.10.017.1.jpeg",
  "02.11.001.2": "02.11.001.2.jpeg",
  "02.11.002.2": "02.11.002.2.jpeg",
  "02.11.003.2": "02.11.003.2.jpeg",
  "02.11.004.2": "02.11.004.2.jpeg",
  "02.12.001.1": "02.12.001.1.jpeg",
  "02.12.002.1": "02.12.002.1.jpeg",
  "02.12.003.1": "02.12.003.1.jpeg",
  "02.12.004.1": "02.12.004.1.jpeg",
  "02.12.006.1": "02.12.006.1.jpeg",
  "02.12.007.1": "02.12.007.1.jpeg",
  "02.12.008.1": "02.12.008.1.jpeg",
  "02.12.009.1": "02.12.009.1.jpeg",
  "02.12.010.1": "02.12.010.1.jpeg",
  "02.12.011.1": "02.12.011.1.jpeg",
  "02.12.012.1": "02.12.012.1.jpeg",
  "02.12.013.1": "02.12.013.1.jpeg",
  "02.12.025.1": "02.12.025.1.png",
  "02.12.026.1": "02.12.026.1.png",
  "02.12.027.1": "02.12.027.1.png",
  "02.13.001.1": "02.13.001.1.jpeg",
  "02.13.002.1": "02.13.002.1.jpeg",
  "02.13.003.1": "02.13.003.1.jpeg",
  "02.13.004.1": "02.13.004.1.jpeg",
  "02.13.005.1": "02.13.005.1.jpeg",
  "02.13.006.1": "02.13.006.1.jpeg",
  "02.13.007.2": "02.13.007.2.jpeg",
  "02.13.008.2": "02.13.008.2.jpeg",
  "02.13.009.2": "02.13.009.2.jpeg",
  "02.13.010.1": "02.13.010.1.jpeg",
  "02.13.013.1": "02.13.013.1.jpeg",
  "02.13.014.1": "02.13.014.1.jpeg",
  "02.13.015.1": "02.13.015.1.jpeg",
  "02.13.016.1": "02.13.016.1.jpeg",
  "02.13.017.1": "02.13.017.1.jpeg",
  "02.13.018.1": "02.13.018.1.jpeg",
  "02.13.019.1": "02.13.019.1.jpeg",
  "02.13.020.1": "02.13.020.1.jpeg",
  "02.13.021.1": "02.13.021.1.jpeg",
  "02.13.022.1": "02.13.022.1.jpeg",
  "02.13.023.1": "02.13.023.1.jpeg",
  "02.13.024.1": "02.13.024.1.jpeg",
  "02.13.025.1": "02.13.025.1.jpeg",
  "02.13.026.1": "02.13.026.1.jpeg",
  "02.13.027.1": "02.13.027.1.jpeg",
  "02.13.028.1": "02.13.028.1.jpeg",
  "02.13.029.1": "02.13.029.1.jpeg",
  "02.13.031.1": "02.13.031.1.jpeg",
  "02.13.033.1": "02.13.033.1.jpeg",
  "02.13.034.1": "02.13.034.1.jpeg",
  "02.13.036.1": "02.13.036.1.jpeg",
  "02.13.037.1": "02.13.037.1.jpeg",
  "02.13.038.1": "02.13.038.1.jpeg",
  "02.13.039.1": "02.13.039.1.jpeg",
  "02.13.040.1": "02.13.040.1.jpeg",
  "02.13.041.1": "02.13.041.1.jpeg",
  "02.13.042.1": "02.13.042.1.jpeg",
  "02.13.043.1": "02.13.043.1.jpeg",
  "02.13.044.2": "02.13.044.2.jpeg",
  "02.13.045.2": "02.13.045.2.jpeg",
  "02.13.046.2": "02.13.046.2.jpeg",
  "02.13.047.2": "02.13.047.2.jpeg",
  "02.13.048.2": "02.13.048.2.jpeg",
  "02.13.063.1": "02.13.063.1.jpeg",
  "02.13.064.1": "02.13.064.1.jpeg",
  "02.13.065.1": "02.13.065.1.jpeg",
  "02.13.066.1": "02.13.066.1.jpeg",
  "02.13.083.1": "02.13.083.1.jpeg",
  "02.13.097.2": "02.13.097.2.jpeg",
  "02.13.098.2": "02.13.098.2.jpeg",
  "02.13.099.2": "02.13.099.2.jpeg",
  "02.13.100.2": "02.13.100.2.jpeg",
  "02.13.101.2": "02.13.101.2.jpeg",
  "02.13.103.2": "02.13.103.2.jpeg",
  "02.13.104.2": "02.13.104.2.jpeg",
  "02.13.111.2": "02.13.111.2.jpeg",
  "02.13.112.2": "02.13.112.2.jpeg",
  "02.13.114.1": "02.13.114.1.jpeg",
  "02.13.116.1": "02.13.116.1.jpeg",
  "02.13.118.1": "02.13.118.1.jpeg",
  "02.13.119.1": "02.13.119.1.jpeg",
  "02.13.120.1": "02.13.120.1.jpeg",
  "02.13.124.1": "02.13.124.1.jpeg",
  "02.13.126.1": "02.13.126.1.png",
  "02.13.141.1": "02.13.141.1.jpeg",
  "02.13.154.1": "02.13.154.1.jpeg",
  "02.13.159.2": "02.13.159.2.jpeg",
  "02.13.161.1": "02.13.161.1.jpeg",
  "02.13.188.1": "02.13.188.1.png",
  "02.13.189.1": "02.13.189.1.png",
  "02.13.190.1": "02.13.190.1.png",
  "02.13.191.1": "02.13.191.1.png",
  "02.13.192.1": "02.13.192.1.png",
  "02.13.193.1": "02.13.193.1.png",
  "02.13.194.1": "02.13.194.1.png",
  "02.13.198.1": "02.13.198.1.jpeg",
  "02.13.199.1": "02.13.199.1.jpeg",
  "02.13.201.1": "02.13.201.1.jpeg",
  "02.13.205.1": "02.13.205.1.jpeg",
  "02.13.206.1": "02.13.206.1.jpeg",
  "02.13.207.1": "02.13.207.1.jpeg",
  "02.13.210.1": "02.13.210.1.jpeg",
  "02.13.211.1": "02.13.211.1.jpeg",
  "02.13.213.1": "02.13.213.1.jpeg",
  "02.13.214.1": "02.13.214.1.jpeg",
  "02.13.215.1": "02.13.215.1.jpeg",
  "02.13.263.1": "02.13.263.1.jpeg",
  "02.13.343.1": "02.13.343.1.png",
  "02.13.344.1": "02.13.344.1.png",
  "02.13.345.1": "02.13.345.1.png",
  "02.13.398.1": "02.13.398.1.jpeg",
  "02.13.418.1": "02.13.418.1.jpeg",
  "02.13.419.1": "02.13.419.1.jpeg",
  "02.13.420.1": "02.13.420.1.jpeg",
  "02.13.421.1": "02.13.421.1.jpeg",
  "02.13.422.1": "02.13.422.1.jpeg",
  "02.13.423.1": "02.13.423.1.jpeg",
  "02.14.001.1": "02.14.001.1.jpeg",
  "02.14.008.1": "02.14.008.1.jpeg",
  "02.14.010.1": "02.14.010.1.jpeg",
  "02.14.014.2": "02.14.014.2.jpeg",
  "02.14.017.1": "02.14.017.1.jpeg",
  "02.14.054.1": "02.14.054.1.png",
  "02.14.060.1": "02.14.060.1.png",
  "02.15.001.1": "02.15.001.1.jpeg",
  "02.15.002.1": "02.15.002.1.jpeg",
  "02.16.002.1": "02.16.002.1.jpeg",
  "02.16.003.1": "02.16.003.1.jpeg",
  "02.16.004.1": "02.16.004.1.jpeg",
  "02.16.005.1": "02.16.005.1.jpeg",
  "02.16.006.1": "02.16.006.1.jpeg",
  "02.16.007.1": "02.16.007.1.jpeg",
  "02.16.008.1": "02.16.008.1.jpeg",
  "02.16.013.1": "02.16.013.1.jpeg",
  "02.17.001.1": "02.17.001.1.jpeg",
  "02.17.003.1": "02.17.003.1.jpeg",
  "02.17.004.1": "02.17.004.1.jpeg",
  "02.17.005.1": "02.17.005.1.jpeg",
  "02.17.007.1": "02.17.007.1.jpeg",
  "02.17.008.1": "02.17.008.1.jpeg",
  "02.17.009.1": "02.17.009.1.jpeg",
  "02.17.010.1": "02.17.010.1.jpeg",
  "02.18.001.1": "02.18.001.1.jpeg",
  "02.18.003.1": "02.18.003.1.jpeg",
  "02.18.004.1": "02.18.004.1.jpeg",
  "02.18.005.1": "02.18.005.1.jpeg",
  "02.18.006.1": "02.18.006.1.jpeg",
  "02.18.007.1": "02.18.007.1.jpeg",
  "02.18.008.1": "02.18.008.1.jpeg",
  "02.18.017.1": "02.18.017.1.jpeg",
  "02.18.020.1": "02.18.020.1.jpeg",
  "02.19.005.1": "02.19.005.1.jpeg",
  "02.19.006.1": "02.19.006.1.jpeg",
  "02.19.007.1": "02.19.007.1.jpeg",
  "02.19.008.1": "02.19.008.1.jpeg",
  "02.19.009.1": "02.19.009.1.jpeg",
  "02.19.010.1": "02.19.010.1.jpeg",
  "02.19.011.1": "02.19.011.1.jpeg",
  "02.19.019.1": "02.19.019.1.jpeg",
  "02.19.035.1": "02.19.035.1.jpeg",
  "02.19.038.1": "02.19.038.1.jpeg",
  "02.19.039.1": "02.19.039.1.jpeg",
  "02.19.040.1": "02.19.040.1.jpeg",
  "02.19.043.1": "02.19.043.1.png",
  "02.19.044.1": "02.19.044.1.png",
  "02.19.046.1": "02.19.046.1.png",
  "02.19.071.1": "02.19.071.1.png",
  "02.19.072.1": "02.19.072.1.png",
  "02.19.073.1": "02.19.073.1.png",
  "02.19.093.1": "02.19.093.1.png",
  "02.20.001.2": "02.20.001.2.jpeg",
  "02.20.002.2": "02.20.002.2.jpeg",
  "02.20.004.2": "02.20.004.2.jpeg",
  "02.20.005.2": "02.20.005.2.jpeg",
  "02.20.006.2": "02.20.006.2.jpeg",
  "02.20.007.2": "02.20.007.2.jpeg",
  "02.21.002.1": "02.21.002.1.jpeg",
  "02.21.003.1": "02.21.003.1.jpeg",
  "02.21.004.1": "02.21.004.1.jpeg",
  "02.21.006.1": "02.21.006.1.jpeg",
  "02.21.007.1": "02.21.007.1.jpeg",
  "02.21.008.1": "02.21.008.1.jpeg",
  "02.21.009.1": "02.21.009.1.jpeg",
  "02.21.035.1": "02.21.035.1.png",
  "02.21.036.1": "02.21.036.1.png",
  "02.21.037.1": "02.21.037.1.png",
  "02.21.038.1": "02.21.038.1.png",
  "02.22.001.1": "02.22.001.1.jpeg",
  "02.22.002.1": "02.22.002.1.jpeg",
  "02.22.003.1": "02.22.003.1.jpeg",
  "02.22.004.1": "02.22.004.1.jpeg",
  "02.22.005.1": "02.22.005.1.jpeg",
  "02.22.006.1": "02.22.006.1.jpeg",
  "02.22.007.1": "02.22.007.1.jpeg",
  "02.22.008.1": "02.22.008.1.jpeg",
  "02.22.011.1": "02.22.011.1.jpeg",
  "02.22.012.1": "02.22.012.1.jpeg",
  "02.22.013.1": "02.22.013.1.jpeg",
  "02.22.014.1": "02.22.014.1.jpeg",
  "02.22.029.1": "02.22.029.1.jpeg",
  "02.22.032.1": "02.22.032.1.jpeg",
  "02.22.033.1": "02.22.033.1.jpeg",
  "02.22.036.1": "02.22.036.1.jpeg",
  "02.22.044.1": "02.22.044.1.jpeg",
  "02.22.045.1": "02.22.045.1.jpeg",
  "02.22.130.1": "02.22.130.1.jpeg",
  "02.22.144.1": "02.22.144.1.jpeg",
  "02.22.149.1": "02.22.149.1.jpeg",
  "02.22.150.1": "02.22.150.1.jpeg",
  "02.22.151.1": "02.22.151.1.jpeg",
  "02.22.174.1": "02.22.174.1.jpeg",
  "02.22.319.1": "02.22.319.1.jpeg",
  "02.22.657.1": "02.22.657.1.jpeg",
  "02.23.009.1": "02.23.009.1.jpeg",
  "02.24.001.2": "02.24.001.2.jpeg",
  "02.24.054.2": "02.24.054.2.jpeg",
  "03.05.020.1": "03.05.020.1.jpeg",
  "03.11.055.2": "03.11.055.2.png",
  "04.02.004.1": "04.02.004.1.jpeg",
  "04.02.009.1": "04.02.009.1.jpeg",
  "04.02.010.1": "04.02.010.1.jpeg",
  "05.01.001.1": "05.01.001.1.jpeg",
  "05.01.002.1": "05.01.002.1.jpeg",
  "05.01.003.1": "05.01.003.1.jpeg",
  "05.01.004.1": "05.01.004.1.jpeg",
  "05.01.005.1": "05.01.005.1.jpeg",
  "05.02.001.1": "05.02.001.1.jpeg",
  "05.02.002.1": "05.02.002.1.jpeg",
  "05.02.003.1": "05.02.003.1.jpeg",
  "05.03.001.1": "05.03.001.1.jpeg",
  "05.03.002.1": "05.03.002.1.jpeg",
  "05.04.001.1": "05.04.001.1.jpeg",
  "05.04.002.1": "05.04.002.1.jpeg",
  "06.03.007.1": "06.03.007.1.jpeg",
  "08.01.001.2": "08.01.001.2.jpeg",
  "08.01.002.2": "08.01.002.2.jpeg",
  "08.01.003.2": "08.01.003.2.jpeg",
  "08.01.005.2": "08.01.005.2.jpeg",
  "08.01.006.2": "08.01.006.2.jpeg",
  "08.01.007.2": "08.01.007.2.jpeg",
  "08.01.008.2": "08.01.008.2.jpeg",
  "08.01.009.2": "08.01.009.2.jpeg",
  "08.01.010.2": "08.01.010.2.jpeg",
  "08.01.011.2": "08.01.011.2.jpeg",
  "08.01.013.2": "08.01.013.2.jpeg",
  "08.01.014.2": "08.01.014.2.jpeg",
  "08.01.016.2": "08.01.016.2.jpeg",
  "08.01.017.2": "08.01.017.2.jpeg",
  "08.01.018.2": "08.01.018.2.jpeg",
  "08.01.019.2": "08.01.019.2.jpeg",
  "08.01.020.2": "08.01.020.2.jpeg",
  "08.01.021.2": "08.01.021.2.jpeg",
  "08.01.022.2": "08.01.022.2.jpeg",
  "08.01.023.2": "08.01.023.2.jpeg",
  "08.01.024.2": "08.01.024.2.jpeg",
  "08.01.025.2": "08.01.025.2.jpeg",
  "08.01.026.2": "08.01.026.2.jpeg",
  "08.01.027.2": "08.01.027.2.jpeg",
  "08.01.028.2": "08.01.028.2.jpeg",
  "08.01.029.2": "08.01.029.2.jpeg",
  "08.01.030.2": "08.01.030.2.jpeg",
  "08.01.031.2": "08.01.031.2.jpeg",
  "08.01.032.2": "08.01.032.2.jpeg",
  "08.01.034.2": "08.01.034.2.jpeg",
  "08.01.035.2": "08.01.035.2.jpeg",
  "08.01.036.2": "08.01.036.2.jpeg",
  "08.01.038.2": "08.01.038.2.jpeg",
  "08.01.145.3": "08.01.145.3.jpeg",
  "08.01.149.2": "08.01.149.2.jpeg",
  "08.01.163.2": "08.01.163.2.jpeg",
  "10.06.049.2": "10.06.049.2.jpeg",
  "21.06.002.1": "21.06.002.1.jpeg",
  "21.06.003.1": "21.06.003.1.jpeg"
};
  return Object.prototype.hasOwnProperty.call(fotos,codigo) ? "https://raw.githubusercontent.com/davilameudd-byte/qrcode_hma/fe0633f47a042752e0e5971006d7d71165f14c5d/fotos/"+encodeURIComponent(fotos[codigo]) : "";
}
