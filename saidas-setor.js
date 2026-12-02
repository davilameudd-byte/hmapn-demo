(() => {
  'use strict';
  const api = window.HMAPN_API;

  const $ = id => document.getElementById(id);
  const form = $('saidas-filtros');
  const status = $('saidas-status');
  const filtroSetor = $('saidas-setor');
  const numero = new Intl.NumberFormat('pt-BR');
  const dataImportacao = new Intl.DateTimeFormat('pt-BR', {dateStyle:'short', timeStyle:'short', timeZone:'America/Sao_Paulo'});
  let requisicao = 0;
  let carregando = false;

  function tabela(id, linhas, colunas) {
    const corpo = $(id);
    corpo.replaceChildren();
    if (!linhas.length) {
      const celula = corpo.insertRow().insertCell();
      celula.colSpan = colunas;
      celula.className = 'table-empty';
      celula.textContent = 'Sem saídas neste recorte.';
      return;
    }
    for (const linha of linhas) {
      const tr = corpo.insertRow();
      for (const valor of linha) {
        tr.insertCell().textContent = typeof valor === 'number' ? numero.format(valor) : valor;
      }
    }
  }

  function exibir(dados) {
    const escolhido = filtroSetor.value;
    filtroSetor.replaceChildren(new Option('Todos os setores', ''), ...dados.opcoes.map(
      ({codigo_setor, setor}) => new Option(setor, codigo_setor)));
    filtroSetor.value = dados.opcoes.some(({codigo_setor}) => codigo_setor === escolhido) ? escolhido : '';
    for (const id of ['registro', 'vivo', 'csv']) {
      const link = $('saidas-' + id);
      if (dados.links[id]) link.href = dados.links[id];
      link.hidden = !dados.links[id];
    }
    $('saidas-pedidos').textContent = numero.format(dados.totais.pedidos);
    $('saidas-itens').textContent = numero.format(dados.totais.itens);
    $('saidas-atendidos').textContent = numero.format(dados.totais.setores);
    tabela('saidas-totais-setor', dados.setores.map(({setor, pedidos, itens, volumes}) => [
      setor, pedidos, itens, Object.entries(volumes)
        .map(([unidade, qtd]) => numero.format(qtd) + ' ' + unidade).join(' · ')
    ]), 4);
    tabela('saidas-totais-material', dados.materiais.map(({codigo_produto, descricao, unidade, quantidade, pedidos}) => [
      codigo_produto + ' · ' + descricao, pedidos, numero.format(quantidade) + ' ' + unidade
    ]), 3);
    const mensagem = !api.local ? 'Demonstração com movimentos fictícios de 20 a 22/11/2026.' : dados.importado_em
      ? 'Última importação da Planilha Adão em ' + dataImportacao.format(new Date(dados.importado_em)) + '.'
      : 'Baixe e importe o CSV da aba Movimentos da Planilha Adão para preencher esta consulta.';
    if (status.textContent !== mensagem) status.textContent = mensagem;
  }

  async function atualizar(forcar = false) {
    if (!$('tab-saidas').classList.contains('active') || (carregando && !forcar)) return;
    const filtros = new URLSearchParams(new FormData(form));
    if (filtros.get('de') && filtros.get('ate') && filtros.get('de') > filtros.get('ate')) {
      ++requisicao;
      carregando = false;
      status.textContent = 'A data final precisa ser igual ou posterior à data inicial.';
      return;
    }
    const id = ++requisicao;
    carregando = true;
    try {
      const dados = await api.request('/api/saidas-setor?' + filtros);
      if (id === requisicao) exibir(dados);
    } catch (erro) {
      if (id === requisicao) status.textContent = 'Falha na atualização. ' + erro.message;
    } finally {
      if (id === requisicao) carregando = false;
    }
  }

  form.addEventListener('submit', evento => {
    evento.preventDefault();
    atualizar(true);
  });
  form.addEventListener('change', () => atualizar(true));
  document.querySelector('[data-tab="saidas"]').hidden = false;
  document.querySelector('.saidas-acoes').hidden = !api.local;
  window.HMAPN_SAIDAS = {atualizar};
})();
