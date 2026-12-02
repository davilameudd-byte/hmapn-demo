export function graficos(numero) {
  function criar(tag, classe, texto) {
    const el = document.createElement(tag);
    el.className = classe;
    if (texto != null) el.textContent = texto;
    return el;
  }

  function vazio(destino, texto = 'Sem dados para este filtro.') {
    destino.replaceChildren(criar('p', 'vazio', texto));
  }

  function legendaItens(itens) {
    const legenda = criar('ul', 'legenda-grafico');
    for (const {cor, nome, valor} of itens) {
      const li = criar('li', '');
      const ponto = criar('i', 'ponto');
      ponto.style.background = cor;
      li.append(ponto, criar('span', '', nome));
      if (valor != null) li.append(criar('strong', '', numero(valor)));
      legenda.append(li);
    }
    return legenda;
  }

  function tendencia(destino, serie) {
    if (!serie.length) return vazio(destino);
    const pico = Math.max(1, ...serie.map(p => Math.max(p.entradas, p.saidas)));
    const escala = pico <= 4 ? pico : Math.ceil(pico / 4) * 4;
    const eixo = criar('div', 'eixo-valores');
    eixo.append(criar('span', '', numero(escala)), criar('span', '', '0'));
    const grafico = criar('div', 'tendencia');
    for (const {grupo, entradas, saidas} of serie) {
      const rotulo = grupo.length === 7 ? grupo.slice(5) + '/' + grupo.slice(0,4) : grupo.slice(8) + '/' + grupo.slice(5,7);
      const coluna = criar('div', 'coluna-tempo');
      coluna.title = `${rotulo} · ${numero(entradas)} entradas · ${numero(saidas)} saídas`;
      coluna.tabIndex = 0;
      coluna.setAttribute('aria-label', coluna.title);
      const par = criar('div', 'par-barras');
      for (const [valor, classe] of [[entradas, 'entradas'], [saidas, 'saidas']]) {
        const barra = criar('span', 'barra-tempo ' + classe);
        barra.style.height = 100 * valor / escala + '%';
        par.append(barra);
      }
      coluna.append(par, criar('span', 'rotulo-tempo', rotulo));
      grafico.append(coluna);
    }
    const figura = criar('div', 'figura-tempo');
    figura.append(eixo, grafico);
    destino.replaceChildren(figura, legendaItens([{cor:'var(--verde)',nome:'Entradas'},{cor:'var(--azul)',nome:'Saídas'}]));
  }

  function ranking(destino, dados, sufixo = '', selecionar, formatar = numero) {
    if (!dados.length) return vazio(destino);
    const maximo = Math.max(1, ...dados.map(p => p.valor));
    const corpo = criar('div', 'ranking');
    for (const p of dados) {
      const linha = criar(selecionar ? 'button' : 'div', 'ranking-linha');
      if (selecionar) {
        linha.type = 'button';
        linha.onclick = () => selecionar(p);
      }
      const cabecalho = criar('span', 'ranking-rotulo');
      cabecalho.append(criar('span', '', p.nome), criar('strong', '', formatar(p.valor) + sufixo));
      const trilho = criar('span', 'ranking-trilho');
      const barra = criar('i', 'ranking-barra');
      barra.style.width = 100 * p.valor / maximo + '%';
      if (p.cor) barra.style.background = p.cor;
      trilho.append(barra);
      linha.append(cabecalho, trilho);
      corpo.append(linha);
    }
    destino.replaceChildren(corpo);
  }

  function cobertura(destino, estoque) {
    const faixas = [
      {nome:'Sem saldo',cor:'var(--vermelho)',valor:0},
      {nome:'Até 7 dias',cor:'var(--ambar)',valor:0},
      {nome:'Mais de 7 até 30 dias',cor:'var(--azul)',valor:0},
      {nome:'Acima de 30 dias',cor:'var(--verde)',valor:0},
      {nome:'Sem média de consumo',cor:'var(--cinza)',valor:0}
    ];
    if (!estoque.length) return vazio(destino);
    for (const item of estoque) {
      const faixa = item.saldo <= 0 ? 0 : item.cobertura == null ? 4 : item.cobertura <= 7 ? 1 : item.cobertura <= 30 ? 2 : 3;
      faixas[faixa].valor++;
    }
    let inicio = 0;
    const cores = faixas.filter(f=>f.valor).map(f=>{
      const fim = inicio + 100*f.valor/estoque.length;
      const cor = `${f.cor} ${inicio}% ${fim}%`;
      inicio = fim;
      return cor;
    });
    const painel = criar('div', 'cobertura');
    const anel = criar('div', 'anel');
    anel.style.background = 'conic-gradient(' + cores.join(',') + ')';
    const miolo = criar('div', 'anel-centro');
    miolo.append(criar('strong', '', numero(estoque.length)), criar('small', '', 'materiais'));
    anel.append(miolo);
    painel.append(anel, legendaItens(faixas));
    destino.replaceChildren(painel);
  }

  function metricas(destino, valores) {
    if (!valores.length) return vazio(destino, 'Selecione um material com dados neste filtro.');
    destino.replaceChildren(...valores.map(([titulo, valor, unidade, nota])=>{
      const card = criar('article', 'metrica-material');
      card.append(criar('span', '', titulo), criar('strong', '', numero(valor) + (valor != null && unidade ? ' ' + unidade : '')));
      if (nota) card.append(criar('small', '', nota));
      return card;
    }));
  }

  return {tendencia, ranking, cobertura, metricas};
}
