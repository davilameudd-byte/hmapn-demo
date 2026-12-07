import { antes, dobrar, historicoInventarios, hoje, lerGrade, medir, medirInventario, numero } from './logistica.js?v=4';
import { graficos } from './graficos.js?v=2';
import { baixarXlsx } from './excel.js?v=1';
import { entrarWeb, materialAposLogin, painelPublicado, recuperarAcessoWeb, sairWeb, usaLoginWeb } from './acesso-web.js?v=2';

const $ = id => document.getElementById(id);
const grafo = graficos(numero);
const telas = {
  gestao:['Almoxarifado','Controle logístico'], saidas:['Distribuição','Consumo por setor'],
  etiquetas:['Materiais','Gerador de etiquetas'], estoque:['Almoxarifado','Controle de materiais'], movimentar:['Operação','Entradas e saídas'],
  inventario:['Inventário','Acurácia do estoque'], contar:['Inventário','Contagem de material']
};
// Páginas liberadas para o perfil colaborador (o servidor também confere cada ação).
const paginasColaborador = new Set(['movimentar','contar']);
// Pedido sem resposta do servidor fica guardado no navegador para ser reenviado com o mesmo código,
// mesmo depois de recarregar a página. O servidor reconhece o código e não duplica o lançamento.
const CHAVE_PENDENTE = 'hmapn-pedido-pendente';
const guardarPendente = pedido => { try {
  if (pedido) localStorage.setItem(CHAVE_PENDENTE, JSON.stringify(pedido)); else localStorage.removeItem(CHAVE_PENDENTE);
} catch (_) {} };
const lerPendente = () => { try { return JSON.parse(localStorage.getItem(CHAVE_PENDENTE) || 'null'); } catch (_) { return null; } };
let base, fonte, rubrica, consulta, geracao = 0, pagina = 'gestao', tipo = 'SAIDA';
let enviando = false, pendente = null;
let dias = 30, periodoConsumo;
let codigoLido = '', estoqueVisivel = [];
let entradaVisao, entradaConsumo, transicaoAbas;
let permiteAnimar = false;
window.gsap?.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
  permiteAnimar = true;
  return () => {
    permiteAnimar = false;
    cancelarEntradas();
    cancelarTransicaoAbas();
  };
});
window.addEventListener('beforeprint', () => {
  cancelarEntradas();
  cancelarTransicaoAbas();
});
const carrinho = new Map();
const unidade = u => u === 'SEM_UNIDADE' ? 'Sem unidade' : u;
const relogio = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',timeStyle:'medium'});
const dataBR = d => d.split('-').reverse().join('/');

function mensagem(texto, tipo = '') {
  $('status').textContent = texto;
  $('status').className = 'aviso ' + tipo;
}
function elemento(tag, texto) {
  const el = document.createElement(tag);
  if (texto !== undefined) el.textContent = texto;
  return el;
}
function tabela(id,titulos,linhas) {
  const destino = $(id);
  if (!linhas.length) {
    const vazio = elemento('p','Sem registros para este filtro.');
    vazio.className = 'vazio';
    destino.replaceChildren(vazio);
    return;
  }
  const table = elemento('table'), head = table.createTHead().insertRow();
  for (const titulo of titulos) {
    const th = elemento('th',titulo);
    th.scope = 'col';
    head.append(th);
  }
  const corpo = table.createTBody();
  for (const dados of linhas) {
    const linha = corpo.insertRow();
    for (const valor of dados) linha.insertCell().textContent = typeof valor === 'number' ? numero(valor) : valor;
  }
  destino.replaceChildren(table);
}

function seletor(el, opcoes, padrao) {
  const valor = el.value;
  el.replaceChildren(new Option(padrao,''), ...opcoes.map(x=>new Option(x.nome,x.codigo)));
  if (opcoes.some(x=>x.codigo===valor)) el.value=valor;
}
function definirPeriodo(de, ate) {
  periodoConsumo = {de,ate};
  $('de').value=de;
  $('ate').value=ate;
  $('erro-filtros').hidden=true;
  document.querySelectorAll('[data-dias]').forEach(botao=>botao.setAttribute('aria-pressed', Number(botao.dataset.dias)===dias));
}
function datasAutomaticas() {
  if (dias) { const atual=hoje(); definirPeriodo(antes(atual,dias-1),atual); }
}
function periodoReferenciaEstoque(ate = hoje()) {
  return {de:antes(ate,29),ate};
}
function selecionarPrimeiro(el, opcoes) {
  const atual = el.value;
  el.replaceChildren(...opcoes.map(x=>new Option(x.nome,x.codigo)));
  if (!opcoes.length) el.replaceChildren(new Option('Sem materiais para este filtro',''));
  if (opcoes.some(x=>x.codigo===atual)) el.value=atual;
  el.disabled = opcoes.length === 0;
}
function indicadoresEstoque(itens) {
  const p = itens.find(x=>String(x.codigo)===$('material-estoque').value);
  const u = p && unidade(p.unidade);
  grafo.metricas($('metricas-estoque'),p ? [
    ['Saldo atual',p.saldo,u],
    ['Saldo em dias',p.cobertura,'dias',p.cobertura==null?'Sem média de consumo':'Saldo ÷ CMD geral'],
    ['CMD geral',p.cmd,u+'/dia'],
    ['CMM estimado',p.cmm,u+'/mês']
  ] : []);
}
const moeda = v => v == null ? '—' : v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const custoUnitario = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:6});
let gruposEstoque = {}, grupoAberto, cartaoDetalhe;

function mostrarDetalheEstoque() {
  const termo = dobrar($('busca-detalhe-estoque').value.trim());
  const materiais = gruposEstoque[grupoAberto].filter(p=>
    dobrar(p.codigo+' '+p.descricao+' '+p.categoria).includes(termo));
  if (grupoAberto === 'total-saidas') materiais.sort((a,b)=>a.cobertura-b.cobertura);
  $('contagem-detalhe-estoque').textContent=numero(materiais.length)+' de '+numero(gruposEstoque[grupoAberto].length)+' materiais';
  const colunas = [
    ['Material',p=>p.descricao],
    ['Saldo atual',p=>numero(p.saldo)+' '+unidade(p.unidade)],
    ['Cobertura',p=>p.cobertura==null?'—':numero(p.cobertura)+' dias']
  ];
  if ($('colunas-detalhe-estoque').checked) colunas.push(
    ['Código',p=>p.codigo],['Categoria',p=>p.categoria],['Saldo inicial',p=>numero(p.inicial)],
    ['Custo médio unitário',p=>Number.isFinite(p.custo)?custoUnitario.format(p.custo):'—'],
    ['Valor em estoque',p=>Number.isFinite(p.custo)?moeda(p.custo*p.saldo):'—'],
    ['CMD',p=>numero(p.cmd)],['CMM estimado',p=>numero(p.cmm)]
  );
  tabela('lista-detalhe-estoque',colunas.map(([titulo])=>titulo),materiais.map(p=>colunas.map(([,valor])=>valor(p))));
}
for (const cartao of document.querySelectorAll('[data-estoque]')) {
  cartao.onclick=()=>{
    grupoAberto=cartao.dataset.estoque;
    $('titulo-detalhe-estoque').textContent=cartao.querySelector('span').textContent;
    $('busca-detalhe-estoque').value='';
    $('colunas-detalhe-estoque').checked=grupoAberto==='total-entradas';
    mostrarDetalheEstoque();
    $('lista-detalhe-estoque').scrollTo(0,0);
    cartaoDetalhe=cartao;
    $('detalhe-estoque').showModal();
  };
}
$('busca-detalhe-estoque').oninput=mostrarDetalheEstoque;
$('colunas-detalhe-estoque').onchange=mostrarDetalheEstoque;
$('detalhe-estoque').addEventListener('close',()=>{
  cartaoDetalhe?.focus({preventScroll:true});
  cartaoDetalhe=undefined;
});

function mostrar({ animarConsumo = false } = {}) {
  if (!base) return;
  const {de,ate}=periodoConsumo;
  const setor=$('setor-filtro').value, atual=hoje();
  const a=medir(base,{de,ate,setor,referenciaEstoque:periodoReferenciaEstoque(atual)},atual);
  const precos = new Map(a.estoque.map(p=>[p.codigo,p.custo]));
  const categorias = new Map(), custos = new Map(), semPreco = new Set();
  const precificados = a.estoque.filter(p=>Number.isFinite(p.custo));
  for(const p of precificados) categorias.set(p.categoria,(categorias.get(p.categoria)||0)+p.custo*p.saldo);
  for(const p of a.consumo) {
    const custo=precos.get(p.codigo);
    if(Number.isFinite(custo)) custos.set(p.setorCodigo,(custos.get(p.setorCodigo)||0)+p.total*custo);
    else semPreco.add(p.setorCodigo);
  }
  const grupos = {
    'total-entradas':a.estoque,
    'total-saidas':a.estoque.filter(p=>p.saldo>0 && p.cobertura!=null && p.cobertura<=7),
    'total-linhas':a.estoque.filter(p=>p.cobertura>90),
    'total-setores':a.estoque.filter(p=>p.saldo>0 && !(p.cmd>0)),
    'total-zerados':a.estoque.filter(p=>p.saldo<=0)
  };
  gruposEstoque = grupos;
  for (const [id, materiais] of Object.entries(grupos)) $(id).textContent=numero(materiais.length);
  $('total-entradas').textContent=moeda(precificados.length?Array.from(categorias.values()).reduce((a,b)=>a+b,0):null);
  $('total-entradas').nextElementSibling.textContent=precificados.length===a.estoque.length?'Saldo × custo médio':precificados.length+' de '+a.estoque.length+' materiais com custo';
  if ($('detalhe-estoque').open) mostrarDetalheEstoque();
  const recorte=$('setor-filtro').selectedOptions[0].textContent+' · '+dataBR(de)+' a '+dataBR(ate);
  const mudouRecorte = $('recorte-gestao').textContent !== recorte;
  $('recorte-gestao').textContent=$('recorte-saidas').textContent=recorte;
  $('janela-estoque').textContent='Cobertura atual em dias = saldo atual ÷ consumo médio diário.';
  const rankingValor=(id,lista)=>grafo.ranking($(id),lista.sort((x,y)=>y.valor-x.valor).slice(0,10),'',null,moeda);
  rankingValor('serie',a.setores.filter(s=>custos.has(s.codigo)).map(s=>({nome:s.nome+(semPreco.has(s.codigo)?' (parcial)':''),valor:custos.get(s.codigo)})));
  rankingValor('setores',Array.from(categorias,([nome,valor])=>({nome,valor})));
  grafo.cobertura($('faixas'),a.estoque);
  const setores=a.setores.filter(s=>dobrar(s.nome).includes(dobrar($('busca-consumo').value)));
  const lideres=setores.filter(s=>s.pedidos===setores[0]?.pedidos);
  $('lider-setor').textContent=lideres.length?'Mais saídas: '+lideres.map(s=>s.nome).join(', ')+' · '+setores[0].pedidos:'Sem saída no período';
  grafo.ranking($('ranking-consumo'),setores.map(s=>({nome:s.nome,valor:s.pedidos})));
  tabela('consumo',['Setor','Saídas','Materiais distintos','Volume por unidade','Custo estimado'],setores.map(s=>[
    s.nome,s.pedidos,new Set(a.consumo.filter(p=>p.setorCodigo===s.codigo).map(p=>p.codigo)).size,
    s.volumes.map(([u,q])=>numero(q)+' '+u).join(' · '),moeda(custos.get(s.codigo))+(semPreco.has(s.codigo)?' (custo incompleto)':'')
  ]));
  const buscaEstoque=dobrar($('busca-estoque').value);
  estoqueVisivel=a.estoque.filter(x=>dobrar(x.codigo+' '+x.descricao+' '+x.categoria).includes(buscaEstoque));
  selecionarPrimeiro($('material-estoque'),estoqueVisivel.map(x=>({codigo:String(x.codigo),nome:x.codigo+' · '+x.descricao})));
  indicadoresEstoque(estoqueVisivel);
  if (pagina==='etiquetas') montarEtiqueta(a.estoque);
  const risco=estoqueVisivel.filter(x=>x.saldo<=0 || x.cobertura!=null)
    .map(x=>({nome:x.descricao,valor:x.saldo<=0?0:x.cobertura,codigo:x.codigo}))
    .sort((x,y)=>x.valor-y.valor).slice(0,8);
  for (const x of risco) x.cor=x.valor<=0?'var(--vermelho)':x.valor<=7?'var(--ambar)':x.valor<=30?'var(--azul)':'var(--verde)';
  grafo.ranking($('risco'),risco,' dias',x=>{
    $('material-estoque').value=x.codigo;
    indicadoresEstoque(estoqueVisivel);
    $('material-estoque').focus();
  });
  tabela('estoque',['Código','Material','Categoria','Unidade','Saldo','CMD geral','CMM estimado','Saldo em dias'],estoqueVisivel
    .map(x=>[x.codigo,x.descricao,x.categoria,unidade(x.unidade),x.saldo,numero(x.cmd),numero(x.cmm),numero(x.cobertura)]));
  if (animarConsumo && mudouRecorte && permiteAnimar) animarRecorte();
}
function cancelarEntradas() {
  entradaVisao?.revert();
  entradaConsumo?.revert();
  entradaVisao = undefined;
  entradaConsumo = undefined;
}

function animarBarras(alvo, linhaDoTempo, inicio) {
  const barras = alvo.querySelectorAll('.ranking-barra');
  if (!barras.length) return;
  linhaDoTempo.from(barras, {
    scaleX: 0, duration: 0.46, ease: 'power3.out', stagger: { amount: 0.16 },
    clearProps: 'transform'
  }, inicio);
}

function animarEntradaVisao({ moverPainel = true } = {}) {
  if (!permiteAnimar || document.body.classList.contains('leitura-qr')) return;
  const alvo = $('visao-' + pagina);
  entradaVisao = window.gsap.timeline({ onComplete: () => { entradaVisao = undefined; } });
  if (moverPainel) {
    entradaVisao.from(alvo, {
      y: 16, opacity: 0.25, duration: 0.36, ease: 'power3.out', clearProps: 'transform,opacity'
    });
  }
  animarBarras(alvo, entradaVisao, moverPainel ? 0.12 : 0);
}

function animarRecorte() {
  const alvo = pagina === 'gestao' ? $('serie') : pagina === 'saidas' ? $('resultado-consumo') : null;
  if (!alvo || $('app').hidden) return;
  entradaConsumo?.revert();
  entradaConsumo = window.gsap.timeline({ onComplete: () => { entradaConsumo = undefined; } });
  entradaConsumo.from(alvo, { y: 6, opacity: 0.45, duration: 0.26, clearProps: 'transform,opacity' });
  animarBarras(alvo, entradaConsumo, 0.04);
}

function cancelarTransicaoAbas() {
  const anterior = transicaoAbas;
  transicaoAbas = undefined;
  anterior?.skipTransition();
}

function trocarAba(nome) {
  const interrompeu = Boolean(transicaoAbas);
  cancelarTransicaoAbas();
  if (nome === pagina || !permiteAnimar || $('app').hidden || !document.startViewTransition || interrompeu) {
    navegar(nome);
    return;
  }
  cancelarEntradas();
  const troca = document.startViewTransition(() => {
    if (transicaoAbas === troca) navegar(nome, { animar: false });
  });
  transicaoAbas = troca;
  troca.ready.then(() => {
    if (transicaoAbas === troca) animarEntradaVisao({ moverPainel: false });
  }).catch(() => {});
  troca.finished.finally(() => {
    if (transicaoAbas === troca) transicaoAbas = undefined;
  }).catch(() => {});
}

function navegar(nome, { animar = true } = {}) {
  if (fonte?.perfil === 'colaborador' && !paginasColaborador.has(nome)) return;
  const mudouVisao = nome !== pagina || document.body.classList.contains('leitura-qr');
  if (mudouVisao || !animar) cancelarEntradas();
  document.body.classList.remove('leitura-qr');
  pagina=nome;
  if (nome==='etiquetas' && base) mostrar();
  const [trilha,titulo]=telas[nome];
  $('trilha').textContent=trilha;
  $('titulo').textContent=titulo;
  document.querySelectorAll('[data-visao]').forEach(s=>s.hidden=s.id!=='visao-'+nome);
  for (const botao of $('menu').querySelectorAll('button')) {
    if (botao.dataset.pagina===nome) botao.setAttribute('aria-current','page');
    else botao.removeAttribute('aria-current');
  }
  const recorte = $('recorte-'+nome);
  if (recorte && recorte.previousElementSibling !== $('filtros')) recorte.before($('filtros'));
  if (animar && mudouVisao && !$('app').hidden) animarEntradaVisao();
  if(nome==='etiquetas' && $('status').classList.contains('acao')) mensagem('');
}

function produtos() {
  const termo=dobrar($('busca-produto').value);
  const encontrados=base.produtos.filter(x=>dobrar(x.codigo+' '+x.descricao).includes(termo));
  seletor($('produto'),encontrados.map(x=>({codigo:x.codigo,nome:x.codigo+' · '+x.descricao})),'Selecione o produto');
  if (termo && encontrados.length===1) $('produto').value=encontrados[0].codigo;
  exibirSaldo();
}
function exibirSaldo() {
  const item=base?.produtos.find(x=>x.codigo===$('produto').value);
  $('saldo-produto').textContent=item?item.categoria+' · Saldo de '+numero(item.saldo)+' '+unidade(item.unidade):'';
}
function exibirCarrinho() {
  const lista=elemento('ul');
  lista.className='carrinho-lista';
  for (const [codigo,qtd] of carrinho) {
    const p=base.produtos.find(x=>x.codigo===codigo);
    const li=elemento('li'), remover=elemento('button','Remover');
    remover.className='secundario';
    remover.type='button';
    remover.disabled=!!pendente||enviando;
    remover.setAttribute('aria-label','Remover '+(p?.descricao||codigo));
    remover.onclick=()=>{carrinho.delete(codigo);exibirCarrinho();};
    const editar=elemento('button','Editar');
    editar.type='button'; editar.className='secundario'; editar.disabled=remover.disabled;
    editar.onclick=()=>{
      const campo=elemento('input');campo.type='number';campo.min='1';campo.step='1';campo.value=qtd;
      campo.setAttribute('aria-label','Quantidade de '+p.descricao);
      if(tipo==='SAIDA')campo.max=p.saldo;
      const salvar=elemento('button','Salvar'), cancelar=elemento('button','Cancelar');
      salvar.type=cancelar.type='button';cancelar.onclick=exibirCarrinho;
      salvar.onclick=()=>{
        if(enviando||pendente)return;
        if(!campo.reportValidity()||!Number.isSafeInteger(campo.valueAsNumber))return;
        carrinho.set(codigo,campo.valueAsNumber);exibirCarrinho();
      };
      li.replaceChildren(elemento('span',p.descricao),campo,salvar,cancelar);campo.focus();campo.select();
    };
    li.append(elemento('span',(p?.descricao||codigo)+' · '+numero(qtd)+' '+unidade(p?.unidade||'SEM_UNIDADE')),editar,remover);
    lista.append(li);
  }
  $('carrinho').replaceChildren(carrinho.size?lista:elemento('p','Adicione os materiais que fazem parte do pedido.'));
  const exigeOperador = (base?.operadores?.length||0) > 0;
  $('campo-operador').hidden = !exigeOperador;
  $('operador').required = exigeOperador;
  $('operador').disabled = !!pendente||enviando;
  $('confirmar').disabled=enviando||(!pendente&&(!carrinho.size||(tipo==='SAIDA'&&!$('destino').value)||(exigeOperador&&!$('operador').value)));
  $('descartar-pendente').hidden=!pendente||enviando;
  $('confirmar').textContent=enviando?'Confirmando…':pendente?'Reenviar o mesmo pedido':tipo==='SAIDA'?'Confirmar saída':'Confirmar entrada';
  for (const el of $('adicionar').elements) el.disabled=!!pendente||enviando;
  $('modo-saida').disabled=$('modo-entrada').disabled=!!pendente||enviando;
}
function trocarTipo(novo) {
  if (novo===tipo || pendente || enviando) return;
  if (carrinho.size) { mensagem('Conclua ou esvazie o pedido atual antes de mudar o tipo.','erro');return; }
  tipo=novo;
  $('campo-destino').hidden=tipo==='ENTRADA';
  $('modo-saida').setAttribute('aria-pressed',tipo==='SAIDA');
  $('modo-entrada').setAttribute('aria-pressed',tipo==='ENTRADA');
  exibirCarrinho();
}

async function atualizar() {
  if (!fonte || consulta) return consulta;
  const ciclo=geracao;
  consulta=(async()=>{
    try {
      const dados=await fonte.pedir('base');
      if (ciclo!==geracao) return;
      base=dados;
      seletor($('setor-filtro'),base.setores,'Todos os setores');
      seletor($('destino'),base.setores,'Selecione o setor');
      seletor($('operador'),(base.operadores||[]).map(nome=>({codigo:nome,nome})),'Selecione seu nome');
      if (rubrica==='web' && !pendente && !enviando) restaurarPendente();
      $('inicio').hidden=true;
      const abriuPainel = $('app').hidden;
      $('app').hidden=false;

      $('modo').textContent=rubrica==='demo'?'Demonstração':'Google Planilhas';
      $('fonte').textContent=rubrica==='demo'?'Dados fictícios':'Planilha Adão conectada';
      datasAutomaticas();
      mostrar();
      produtos();
      if(!$('carrinho').querySelector('input'))exibirCarrinho();
      mostrarLancamentos();
      prepararInventario();
      $('exportar-excel').hidden = fonte?.perfil === 'colaborador';
      if (abriuPainel) animarEntradaVisao();
      if (!$('status').classList.contains('acao')) mensagem(rubrica==='demo'
        ? 'Demonstração com dados fictícios. Os lançamentos ficam nesta aba.'
        : 'Planilha Adão atualizada às '+relogio.format(new Date(base.atualizado)));
    } catch (erro) {
      if (ciclo===geracao) mensagem(erro.message,'erro');
      throw erro;
    } finally {
      if (ciclo===geracao) consulta=null;
    }
  })();
  return consulta;
}

const agoraLocal = () => new Date().toLocaleString('sv-SE',{timeZone:'America/Sao_Paulo'}).replace(' ','T');
function criarExemplo() {
  const p=[
    {codigo:'D-101',descricao:'Luva de demonstração',categoria:'EPI',unidade:'CX',inicial:52,saldo:52,custo:24},
    {codigo:'D-102',descricao:'Gaze de demonstração',categoria:'Curativos',unidade:'PCT',inicial:80,saldo:80,custo:5.5},
    {codigo:'D-103',descricao:'Máscara de demonstração',categoria:'EPI',unidade:'UN',inicial:120,saldo:120,custo:0.8},
    {codigo:'D-104',descricao:'Esparadrapo de demonstração',categoria:'Curativos',unidade:'UN',inicial:20,saldo:20,custo:7.4},
    {codigo:'D-105',descricao:'Seringa de demonstração',categoria:'Assistencial',unidade:'CX',inicial:18,saldo:18,custo:21},
    {codigo:'D-106',descricao:'Atadura de demonstração',categoria:'Curativos',unidade:'PCT',inicial:40,saldo:40,custo:6.8},
    {codigo:'D-107',descricao:'Touca de demonstração',categoria:'EPI',unidade:'PCT',inicial:36,saldo:36,custo:8}
  ];
  const setores=[{codigo:'A',nome:'Setor A'},{codigo:'B',nome:'Setor B'},{codigo:'C',nome:'Setor C'}];
  const operadores=['Ana Souza','Bruno Lima','Carla Dias','Diego Rocha','Elisa Martins'];
  const movimentos=[], confirmados=new Map();
  function pedido(dados, dia=hoje()) {
    if (confirmados.has(dados.id)) return confirmados.get(dados.id);
    const variacao=dados.tipo==='SAIDA'?-1:1;
    if (variacao<0&&dados.itens.some(x=>p.find(y=>x.codigo===y.codigo).saldo<x.quantidade)) {
      return {ok:false,mensagem:'Estoque insuficiente para confirmar o pedido inteiro.'};
    }
    for(const [i,x] of dados.itens.entries()) {
      const item=p.find(y=>x.codigo===y.codigo);
      item.saldo+=variacao*x.quantidade;
      movimentos.push({...item,quantidade:x.quantidade,id:dados.id+'-'+(i+1),pedido:dados.id,
        data:dia?dia+'T12:00:00':agoraLocal(),tipo:dados.tipo,setor:dados.setor,destino:setores.find(s=>s.codigo===dados.setor)?.nome||'',
        operador:dados.operador||''});
    }
    const resposta={ok:true,id:dados.id,itens:dados.itens.length};
    confirmados.set(dados.id,resposta);
    return resposta;
  }
  const exemplos=[
    ['B','D-105',6,7],['A','D-101',10,6],['C','D-103',20,5],['A','D-104',20,4],
    ['A','D-101',12,3],['A','D-105',7,3],['B','D-102',9,2],['A','D-102',7,1],
    ['C','D-103',22,0],['B','D-101',4,0],['C','D-106',10,0]
  ];
  exemplos.forEach(([setor,codigo,quantidade,dias],i)=>pedido({id:'DEMO-'+i,tipo:'SAIDA',setor,operador:operadores[i%5],itens:[{codigo,quantidade}]},antes(hoje(),dias)));
  pedido({id:'DEMO-ENT',tipo:'ENTRADA',setor:'',operador:operadores[3],itens:[{codigo:'D-103',quantidade:30}]},antes(hoje(),2));
  const {inventarios,contagens}=inventarioExemplo(p,operadores);
  pedido({id:'DEMO-ENT-2',tipo:'ENTRADA',setor:'',operador:operadores[4],itens:[{codigo:'D-102',quantidade:16}]},antes(hoje(),5));
  return {
    fechar(){},
    async pedir(acao,dados) {
      if(acao==='base') return {produtos:p,setores,operadores,movimentos,inventarios,contagens,
        inventarioAtivo:inventarios.find(i=>i.status==='ABERTO')||null,atualizado:new Date().toISOString()};
      if(acao==='contagem') {
        const ativo=inventarios.find(i=>i.status==='ABERTO');
        if(!ativo) return {ok:false,mensagem:'Nenhum inventário aberto no momento. Peça à gestão para abrir um.'};
        if(contagens.some(c=>c.contagem===dados.id)) return {ok:true,id:dados.id,linhas:dados.linhas.length};
        const item=p.find(x=>x.codigo===dados.codigo);
        for(const l of dados.linhas) contagens.push({contagem:dados.id,inventario:ativo.id,data:agoraLocal(),codigo:item.codigo,descricao:item.descricao,
          unidade:item.unidade,sistema:item.saldo,contado:l.quantidade,lote:l.lote||'',validade:l.validade||'',operador:dados.operador||''});
        return {ok:true,id:dados.id,linhas:dados.linhas.length,inventario:ativo.nome};
      }
      if(acao==='ajuste') {
        if(movimentos.some(m=>m.pedido===dados.id)) return {ok:true,id:dados.id,itens:0};
        const m=medirInventario({produtos:p,contagens,movimentos},dados.inventario);
        const inv=inventarios.find(i=>i.id===dados.inventario);
        const alvo=m.itens.filter(i=>dados.codigos.includes(i.codigo)&&!i.correto&&!i.ajustado);
        if(!alvo.length) return {ok:false,mensagem:'Nenhuma divergência para ajustar nos materiais escolhidos.'};
        for(const [n,i] of alvo.entries()){
          const item=p.find(x=>x.codigo===i.codigo);
          if(item.saldo+i.diferenca<0) return {ok:false,mensagem:'O ajuste deixaria saldo negativo em '+item.descricao+'.'};
        }
        for(const [n,i] of alvo.entries()){
          const item=p.find(x=>x.codigo===i.codigo); item.saldo+=i.diferenca;
          movimentos.push({...item,quantidade:Math.abs(i.diferenca),id:dados.id+'-'+(n+1),pedido:dados.id,data:agoraLocal(),tipo:'AJUSTE',
            variacao:i.diferenca,setor:i.contagem,destino:'Inventário: '+inv.nome,operador:dados.operador||''});
        }
        return {ok:true,id:dados.id,itens:alvo.length};
      }
      if(acao==='inventario') {
        if(dados.acao==='abrir') {
          if(inventarios.some(i=>i.status==='ABERTO')) return {ok:false,mensagem:'Já existe um inventário aberto. Encerre-o antes de abrir outro.'};
          inventarios.push({id:dados.id,nome:dados.nome,aberto:agoraLocal(),status:'ABERTO',encerrado:''});
        } else {
          const inv=inventarios.find(i=>i.id===dados.id); inv.status='ENCERRADO'; inv.encerrado=agoraLocal();
        }
        return {ok:true,id:dados.id};
      }
      if(acao==='pedido') return pedido(dados,null);
      const novas=dados.filter(x=>!p.some(y=>y.codigo===x.codigo));
      p.push(...novas.map(x=>({...x,descricao:x.descricao||x.codigo,unidade:x.unidade?.toUpperCase()||'SEM_UNIDADE',
        categoria:x.categoria||'Sem categoria',inicial:x.quantidade,saldo:x.quantidade})));
      return {novos:novas.length};
    }
  };
}

async function iniciar(nova, modo) {
  fonte?.fechar();
  geracao++;
  consulta=null;
  fonte=nova;
  for (const botao of $('menu').querySelectorAll('[data-pagina]')) {
    botao.hidden = (nova.perfil === 'colaborador' && !paginasColaborador.has(botao.dataset.pagina))
      || ['inventario','contar'].includes(botao.dataset.pagina);
  }
  $('abrir-exemplo').hidden = Boolean(nova.perfil);
  $('sair-web').hidden = !nova.perfil;
  if (nova.perfil === 'colaborador') navegar('movimentar');
  rubrica=modo;
  base=null;
  cancelarEntradas();
  $('app').hidden=true;
  $('inicio').hidden=false;
  $('modo').textContent='Conectando';
  $('fonte').textContent='Google Planilhas';
  carrinho.clear();
  pendente=null;
  mensagem(modo==='demo'?'Carregando demonstração…':'Aguardando a conexão com o Google…');
  try { await atualizar(); }
  catch (_) {}
}
function abrirConexao() {
  if (enviando) { mensagem('Aguarde a confirmação do pedido.','erro');return; }
  if (!usaLoginWeb()) { location.assign(painelPublicado);return; }
  if (fonte?.perfil) atualizar().catch(()=>{});
  else entrarWeb().catch(erro=>mensagem(erro.message,'erro'));
}

for (const id of ['abrir-conexao','conectar-inicio']) $(id).onclick=abrirConexao;
$('abrir-exemplo').onclick=()=>iniciar(criarExemplo(),'demo');
$('sair-web').onclick=()=>{
  if (enviando || pendente) { mensagem('Conclua a confirmação do pedido antes de sair.','erro');return; }
  sairWeb().catch(erro=>mensagem(erro.message,'erro'));
};
$('menu').onclick=evento=>{const botao=evento.target.closest('[data-pagina]');if (botao) trocarAba(botao.dataset.pagina);};
$('filtros').onsubmit=evento=>{
  evento.preventDefault();
  const de=$('de').value, ate=$('ate').value;
  if(de>ate){
    $('erro-filtros').textContent='A data inicial deve ser anterior ou igual à final.';
    $('erro-filtros').hidden=false;
    return;
  }
  definirPeriodo(de,ate);
  mostrar({animarConsumo:true});
};
$('setor-filtro').onchange=()=>mostrar({animarConsumo:true});
for(const id of ['de','ate']) $(id).oninput=()=>{dias=0;};
document.querySelectorAll('[data-dias]').forEach(btn=>btn.onclick=()=>{dias=Number(btn.dataset.dias);datasAutomaticas();mostrar({animarConsumo:true});});
for(const id of ['busca-consumo','busca-estoque']) $(id).oninput=mostrar;
$('material-estoque').onchange=()=>indicadoresEstoque(estoqueVisivel);

$('busca-produto').oninput=produtos;
$('produto').onchange=exibirSaldo;
$('destino').onchange=exibirCarrinho;
$('operador').onchange=exibirCarrinho;
$('descartar-pendente').onclick=()=>{
  if (enviando || !pendente) return;
  if (!confirm('Descartar este pedido? Se ele já tiver sido gravado, continua na planilha. Confira em "Últimos lançamentos".')) return;
  pendente=null; guardarPendente(null); carrinho.clear(); exibirCarrinho();
  mensagem('Pedido pendente descartado.');
};
$('modo-saida').onclick=()=>trocarTipo('SAIDA');
$('modo-entrada').onclick=()=>trocarTipo('ENTRADA');
$('adicionar').onsubmit=evento=>{
  evento.preventDefault();
  if (!base || pendente || enviando) return;
  const codigo=$('produto').value, quantidade=$('quantidade').valueAsNumber;
  if (!codigo || !Number.isSafeInteger(quantidade) || quantidade<=0) return;
  const total=(carrinho.get(codigo)||0)+quantidade;
  if (!Number.isSafeInteger(total)||(!carrinho.has(codigo)&&carrinho.size>=200)) {
    mensagem('Confira a quantidade. O limite é de 200 produtos por pedido.','erro');return;
  }
  carrinho.set(codigo,total);
  $('quantidade').value=1;
  $('busca-produto').value='';
  $('produto').value='';
  produtos();
  exibirCarrinho();
  $('busca-produto').focus();
};
$('confirmar').onclick=async()=>{
  if ($('confirmar').disabled || !fonte) return;
  pendente ||= {id:crypto.randomUUID(),tipo,setor:tipo==='SAIDA'?$('destino').value:'',operador:$('operador').value,
    itens:[...carrinho].map(([codigo,quantidade])=>({codigo,quantidade}))};
  if (rubrica==='web') guardarPendente(pendente);
  enviando=true;
  exibirCarrinho();
  try {
    const r=await fonte.pedir('pedido',pendente);
    const enviado=pendente;
    pendente=null;
    guardarPendente(null);
    if (!r.ok) { mensagem(r.mensagem,'erro');return; }
    carrinho.clear();
    $('operador').value='';
    mensagem((enviado.tipo==='SAIDA'?'Saída':'Entrada')+' registrada'+(enviado.operador?' por '+enviado.operador:'')+'. '+numero(r.itens)+(r.itens===1?' material':' materiais')+' no pedido.','acao');
    if (consulta) await consulta.catch(()=>{});
    await atualizar().catch(()=>{});
  } catch (erro) {
    mensagem(erro.message+' Reenvie o mesmo pedido para evitar duplicidade.','erro');
  } finally {
    enviando=false;
    exibirCarrinho();
  }
};
$('grade').onsubmit=async evento=>{
  evento.preventDefault();
  const botao=$('grade').querySelector('button');
  botao.disabled=true;
  try {
    const grade=lerGrade($('grade-texto').value);
    const r=await fonte.pedir('grade',grade);
    mensagem(numero(r.novos)+' novos materiais cadastrados.','acao');
    $('grade-texto').value='';
    if (consulta) await consulta.catch(()=>{});
    await atualizar().catch(()=>{});
  } catch(erro) { mensagem(erro.message,'erro'); }
  finally{botao.disabled=false;}
};

datasAutomaticas();
if(location.hash==='#saidas') navegar('saidas');
if (usaLoginWeb()) {
  const endereco = new URL(location.href);
  const abrirDireto = endereco.searchParams.get('abrir') === '1';
  if (abrirDireto) {
    endereco.searchParams.delete('abrir');
    history.replaceState(null, '', endereco);
    mensagem('Abrindo a Planilha Adão…');
  }
  recuperarAcessoWeb().then(async acesso=>{
    if (!acesso) {
      if (abrirDireto) await entrarWeb();
      else if (endereco.searchParams.get('cod')) mensagem('Entre com sua conta para ver a ficha do material '+endereco.searchParams.get('cod')+'.');
      return;
    }
    await iniciar(acesso, 'web');
    const material = materialAposLogin();
    if (base && material) acesso.perfil === 'gestor' ? abrirFicha(material) : abrirContagem(material);
  }).catch(erro=>mensagem(erro.message,'erro'));
}
setInterval(()=>{if(!document.hidden && fonte) atualizar().catch(()=>{});},15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden && fonte) atualizar().catch(()=>{});});

function montarEtiqueta(estoque) {
  const termo=dobrar($('busca-etiqueta').value);
  const itens=estoque.filter(p=>dobrar(p.codigo+' '+p.descricao).includes(termo));
  selecionarPrimeiro($('item-etiqueta'),itens.map(p=>({codigo:String(p.codigo),nome:p.codigo+' · '+p.descricao})));
  const p=itens.find(x=>String(x.codigo)===$('item-etiqueta').value);
  if(codigoLido) {
    const encontrado=estoque.find(x=>String(x.codigo)===codigoLido);
    if(encontrado){$('item-etiqueta').value=codigoLido;codigoLido='';montarEtiqueta(estoque);return;}
    const aviso=elemento('article'); aviso.className='ficha-material';
    const buscar=elemento('button','Buscar outro material'); buscar.type='button'; buscar.className='secundario botao-contar';
    buscar.onclick=()=>{ document.body.classList.remove('leitura-qr'); navegar('estoque'); $('busca-estoque').focus(); };
    aviso.append(elemento('small','HMAPN · Almoxarifado'),elemento('h2','Material não encontrado'),
      elemento('p','O código '+codigoLido+' não está cadastrado na '+(rubrica==='demo'?'demonstração':'Planilha Adão')+'. Confira a etiqueta ou procure o material pelo nome.'),buscar);
    $('ficha-et').replaceChildren(aviso);
    return;
  }
  const folha=$('ficha-et');
  folha.replaceChildren();
  gerarFolha(estoque);
  if(!document.body.classList.contains('leitura-qr'))return;
  if (!p) {folha.textContent='Nenhum material encontrado.';return;}
  const saida=base.movimentos.reduce((ultima,m)=>String(m.codigo)===String(p.codigo)&&m.tipo==='SAIDA'&&(!ultima||m.data>ultima.data)?m:ultima,null);
  const inteiro = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
  const numeroFicha = n => n == null ? '—' : n > 0 && n < 1 ? '< 1' : inteiro.format(n);
  const u=unidade(p.unidade);
  const referencia=periodoReferenciaEstoque();
  const ficha=elemento('article'); ficha.className='ficha-material';
  // Cabeçalho: nome, identificação e foto
  const topo=elemento('header'); topo.className='ficha-topo';
  const titulo=elemento('div');
  const chips=elemento('div'); chips.className='ficha-chips';
  for (const texto of [p.codigo,p.categoria,'Unidade: '+u]) chips.append(elemento('span',texto));
  titulo.append(elemento('small','HMAPN · Almoxarifado'),elemento('h2',p.descricao),chips);
  topo.append(titulo);
  const foto=fotosHmapn[String(p.codigo)];
  if(foto){
    const img=elemento('img');img.className='ficha-foto';img.alt='Foto de '+p.descricao;
    img.src='https://raw.githubusercontent.com/davilameudd-byte/qrcode_hma/fe0633f47a042752e0e5971006d7d71165f14c5d/fotos/'+encodeURIComponent(foto);
    img.onerror=()=>img.remove();topo.append(img);
  }
  // Situação pela cobertura (mesmas faixas dos cartões da gestão)
  const [situacao,classe]=situacaoMaterial(p);
  const status=elemento('p','Situação: '+situacao); status.className='ficha-status ficha-'+classe;
  // Indicadores
  const metricas=elemento('div'); metricas.className='metricas-material ficha-metricas';
  for (const [rotulo,valor,nota] of [
    ['Saldo atual',numeroFicha(p.saldo)+' '+u,'Posição agora'],
    ['Saldo em dias',p.cobertura==null?'Sem média':numeroFicha(p.cobertura)+' dias','Saldo ÷ CMD'],
    ['CMD',(p.cmd==null?'—':p.cmd>0&&p.cmd<0.1?'< 0,1':p.cmd.toLocaleString('pt-BR',{maximumFractionDigits:1}))+' '+u+'/dia','Consumo médio diário'],
    ['CMM estimado',numeroFicha(p.cmm)+' '+u,'CMD × 30']
  ]) {
    const card=elemento('div'); card.className='metrica-material';
    card.append(elemento('span',rotulo),elemento('strong',valor),elemento('small',nota));
    metricas.append(card);
  }
  // Detalhes
  const detalhes=elemento('dl'); detalhes.className='ficha-detalhes';
  const item=(rotulo,valor)=>{const d=elemento('div');d.append(elemento('dt',rotulo),elemento('dd',valor));detalhes.append(d);};
  item('Última saída',saida?dataBR(saida.data.slice(0,10))+' às '+saida.data.slice(11,16)+' · '+numeroFicha(saida.quantidade)+' '+unidade(saida.unidade)+' para '+(saida.destino||'—'):'Sem registro');
  item('Origem do CMD',p.origemCmd==='referencia'?'Aba Referência de consumo':'Saídas de '+dataBR(referencia.de)+' a '+dataBR(referencia.ate));
  ficha.append(topo,status,metricas,detalhes);
  if(base.inventarioAtivo){
    const contar=elemento('button','Contar este material · '+base.inventarioAtivo.nome);
    contar.type='button';contar.className='primario botao-contar';contar.onclick=()=>abrirContagem(p.codigo);
    ficha.append(contar);
  }
  folha.append(ficha);
}
$('busca-etiqueta').oninput=mostrar;
$('item-etiqueta').onchange=mostrar;
$('traco-et').onchange=mostrar;
$('imprimir-etiqueta').onclick=()=>window.print();

function gerarFolha(estoque) {
  const folha=$('folha-etiqueta'), botao=$('imprimir-etiqueta');
  const codigos=$('lote-etiquetas').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const campos=['larg-et','alt-et','linha-et'].map(id=>$(id));
  const [largura,altura,linha]=campos.map(c=>c.valueAsNumber);
  const colunas=Math.floor(199/(largura+1));
  const catalogo=new Map(estoque.map(p=>[String(p.codigo),p]));
  const faltantes=codigos.filter(c=>!catalogo.has(c));
  let aviso='';
  if(campos.some(c=>!c.value || !c.validity.valid)||largura*colunas+colunas-1>198) aviso='Ajuste as medidas para caber na folha A4.';
  else if(faltantes.length) aviso='Códigos fora da base: '+[...new Set(faltantes)].join(', ');
  else if(codigos.length>300) aviso='Gere até 300 etiquetas por folha de seleção.';
  $('aviso-et').textContent=aviso;
  botao.disabled=!!aviso||!codigos.length;
  folha.replaceChildren();
  if(botao.disabled)return;
  folha.style.gridTemplateColumns='repeat('+colunas+', '+largura+'mm)';
  // QR sempre aponta para o endereço oficial, mesmo quando a folha é gerada em outra cópia do painel.
  const url=new URL(usaLoginWeb()?location.href:painelPublicado);
  url.hash='';url.search='';
  for(const codigo of codigos){
    url.searchParams.set('cod',codigo);
    const qr=qrcode(0,'M');qr.addData(url.href);qr.make();
    const caixa=elemento('article');caixa.className='et-fisica';caixa.style.height=altura+'mm';caixa.style.border=linha+'mm '+$('traco-et').value+' black';
    const img=elemento('img');img.src=qr.createDataURL(4,16);img.alt='QR para ficha '+codigo;
    img.style.width=Math.min(altura-3,largura*.44)+'mm';
    const nome=elemento('div');nome.append(elemento('strong',codigo),elemento('span',catalogo.get(codigo).descricao));
    caixa.append(img,nome);folha.append(caixa);
  }
}
$('incluir-etiqueta').onclick=()=>{const c=$('item-etiqueta').value;if(c){const lote=$('lote-etiquetas');lote.value=[lote.value.trim(),c].filter(Boolean).join('\n');mostrar();}};
for(const id of ['lote-etiquetas','larg-et','alt-et','linha-et']) $(id).oninput=mostrar;
function abrirFicha(codigo) {
  if(!codigo)return;
  codigoLido=codigo;
  $('busca-etiqueta').value=codigo;
  navegar('etiquetas', { animar: false });
  document.body.classList.add('leitura-qr');
  $('apenas-qr').hidden=false;
  if(base)mostrar();
  $('titulo').textContent='Ficha do material';
  if(!usaLoginWeb() && !base) iniciar(criarExemplo(),'demo');
  $('ficha-et').scrollIntoView({block:'center'});
}
if(!usaLoginWeb()) abrirFicha(new URLSearchParams(location.search).get('cod'));

function restaurarPendente() {
  const salvo=lerPendente();
  if (!salvo?.id || !Array.isArray(salvo.itens) || !salvo.itens.length) return;
  pendente=salvo;
  tipo=salvo.tipo==='ENTRADA'?'ENTRADA':'SAIDA';
  $('campo-destino').hidden=tipo==='ENTRADA';
  $('modo-saida').setAttribute('aria-pressed',tipo==='SAIDA');
  $('modo-entrada').setAttribute('aria-pressed',tipo==='ENTRADA');
  carrinho.clear();
  for (const {codigo,quantidade} of salvo.itens) carrinho.set(codigo,quantidade);
  $('destino').value=salvo.setor||'';
  $('operador').value=salvo.operador||'';
  mensagem('Um pedido ficou sem confirmação do servidor. Clique em "Reenviar o mesmo pedido": se ele já foi gravado, não será duplicado.','erro');
}

// Últimos pedidos com quem lançou, para conferência pela gestão.
function mostrarLancamentos() {
  const area=$('lancamentos');
  const pedidos=new Map();
  for (const m of base?.movimentos||[]) {
    const p=pedidos.get(m.pedido)||{data:m.data,tipo:m.tipo,destino:m.destino,itens:0,operador:m.operador};
    p.itens++;
    pedidos.set(m.pedido,p);
  }
  area.hidden=!pedidos.size;
  if (!pedidos.size) return;
  const recentes=[...pedidos.values()].reverse().sort((a,b)=>b.data.localeCompare(a.data)).slice(0,15);
  tabela('lista-lancamentos',['Data','Tipo','Setor','Materiais','Lançado por'],recentes.map(p=>[
    dataBR(p.data.slice(0,10))+' '+p.data.slice(11,16),rotuloTipo(p.tipo),p.destino||'—',p.itens,p.operador||'Não informado'
  ]));
}

// ===== Inventário =====
const percentual = v => v == null ? '—' : v.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
const dataHoraBR = d => d ? dataBR(d.slice(0,10))+(d.length>10?' '+d.slice(11,16):'') : '—';
const CHAVE_CONTADOR = 'hmapn-contador';
let inventarioEscolhido = '', contagemId = null, contandoAgora = false;
const selecionadosAjuste = new Set();
let ajusteId = null, ajustando = false, ultimoInventario = null;

function inventarioExemplo(produtos, operadores) {
  const inventarios=[], contagens=[];
  const planos=[
    ['Inventário de setembro',91,'ENCERRADO',[5,-3,0,2,0,-4,0]],
    ['Inventário de outubro',61,'ENCERRADO',[0,-2,0,0,1,0,0]],
    ['Inventário de novembro',31,'ENCERRADO',[0,0,0,-1,0,0,0]],
    ['Inventário de dezembro',1,'ABERTO',[0,-2,0,null,0,null,0]]
  ];
  planos.forEach(([nome,dias,status,desvios],n)=>{
    const dia=antes(hoje(),dias), id='INV-'+n;
    inventarios.push({id,nome,aberto:dia+'T08:00:00',status,encerrado:status==='ENCERRADO'?dia+'T17:00:00':''});
    desvios.forEach((desvio,i)=>{
      if(desvio==null)return;
      const item=produtos[i], sistema=item.inicial, hora=String(9+i).padStart(2,'0');
      const contado=sistema+desvio, lotes=i%3===0?[Math.ceil(contado/2),Math.floor(contado/2)]:[contado];
      lotes.forEach((q,k)=>contagens.push({contagem:id+'-'+i,inventario:id,data:dia+'T'+hora+':00:00',codigo:item.codigo,
        descricao:item.descricao,unidade:item.unidade,sistema,contado:q,lote:'L'+(2400+i*7+k),
        validade:antes(hoje(),-(120+i*45+k*60)),operador:operadores[(i+n)%operadores.length]}));
    });
  });
  return {inventarios,contagens};
}

function suportaInventario() { return Boolean(base) && 'inventarioAtivo' in base; }

function prepararInventario() {
  const ok = suportaInventario();
  for (const pg of ['inventario','contar']) {
    const botao = $('menu').querySelector(`[data-pagina="${pg}"]`);
    botao.hidden = !ok || (pg==='inventario' && fonte?.perfil==='colaborador');
  }
  if (!ok) return;
  // Contador
  const nomes = base.operadores || [];
  seletor($('contador'), nomes.map(nome=>({codigo:nome,nome})), 'Selecione seu nome');
  $('campo-contador').hidden = !nomes.length;
  $('contador').required = nomes.length > 0;
  if (!$('contador').value) { try { const salvo=localStorage.getItem(CHAVE_CONTADOR); if (nomes.includes(salvo)) $('contador').value=salvo; } catch (_) {} }
  const ativo = base.inventarioAtivo;
  $('inventario-contar').textContent = ativo ? 'Inventário em andamento: '+ativo.nome : 'Nenhum inventário aberto. A contagem fica disponível quando a gestão abrir um.';
  $('registrar-contagem').disabled = !ativo || contandoAgora;
  materiaisContagem();
  if (!$('lotes-contagem').children.length) novaLinhaLote();
  if (fonte?.perfil !== 'colaborador') mostrarInventario();
}

function materiaisContagem() {
  const termo = dobrar($('busca-contar').value);
  const itens = base.produtos.filter(x=>dobrar(x.codigo+' '+x.descricao).includes(termo));
  selecionarPrimeiro($('material-contar'), itens.map(x=>({codigo:String(x.codigo),nome:x.codigo+' · '+x.descricao})));
  identificarMaterial();
}

function identificarMaterial() {
  const p = base?.produtos.find(x=>String(x.codigo)===$('material-contar').value);
  const caixa = $('identificacao-contar');
  if (!p) { caixa.replaceChildren(elemento('p','Escolha o material ou leia o QR da etiqueta.')); return; }
  const info = [elemento('h3',p.descricao), elemento('strong',p.codigo), elemento('span',p.categoria+' · contar em '+unidade(p.unidade))];
  const foto = fotosHmapn[String(p.codigo)];
  if (foto) {
    const img=elemento('img');img.alt='Foto de '+p.descricao;img.onerror=()=>img.remove();
    img.src='https://raw.githubusercontent.com/davilameudd-byte/qrcode_hma/fe0633f47a042752e0e5971006d7d71165f14c5d/fotos/'+encodeURIComponent(foto);
    info.push(img);
  }
  caixa.replaceChildren(...info);
}

function novaLinhaLote() {
  const n = $('lotes-contagem').children.length + 1;
  const grupo = elemento('fieldset'); grupo.className='lote-contagem';
  grupo.append(elemento('legend', n===1 ? 'Lote' : 'Lote '+n));
  const campo = (rotulo, input) => { const l=elemento('label',rotulo); l.append(input); return l; };
  const qtd = elemento('input'); qtd.type='number'; qtd.min='0'; qtd.step='1'; qtd.required=true; qtd.inputMode='numeric'; qtd.className='qtd-lote';
  const lote = elemento('input'); lote.maxLength=40; lote.className='num-lote'; lote.autocomplete='off';
  const validade = elemento('input'); validade.type='date'; validade.className='val-lote';
  grupo.append(campo('Quantidade',qtd), campo('Lote',lote), campo('Validade',validade));
  if (n > 1) {
    const remover = elemento('button','Remover'); remover.type='button'; remover.className='secundario';
    remover.onclick=()=>{ grupo.remove(); contagemId=null; };
    grupo.append(remover);
  }
  $('lotes-contagem').append(grupo);
  return qtd;
}

function limparContagem() {
  $('lotes-contagem').replaceChildren();
  novaLinhaLote();
  contagemId = null;
}

function abrirContagem(codigo) {
  document.body.classList.remove('leitura-qr');
  navegar('contar', { animar:false });
  if (!base) return;
  $('busca-contar').value = '';
  materiaisContagem();
  if (codigo && base.produtos.some(x=>String(x.codigo)===String(codigo))) $('material-contar').value = String(codigo);
  identificarMaterial();
  limparContagem();
  $('lotes-contagem').querySelector('.qtd-lote')?.focus();
}

$('busca-contar').oninput = ()=>{ materiaisContagem(); contagemId=null; };
$('material-contar').onchange = ()=>{ identificarMaterial(); limparContagem(); };
$('mais-lote').onclick = ()=>{ if ($('lotes-contagem').children.length < 20) novaLinhaLote().focus(); contagemId=null; };
$('lotes-contagem').oninput = ()=>{ contagemId=null; };
$('contador').onchange = ()=>{ try { localStorage.setItem(CHAVE_CONTADOR,$('contador').value); } catch (_) {} };
$('form-contagem').onsubmit = async evento=>{
  evento.preventDefault();
  if (contandoAgora || !fonte || !base?.inventarioAtivo) return;
  if (!$('form-contagem').reportValidity()) return;
  const codigo = $('material-contar').value;
  const material = base.produtos.find(x=>String(x.codigo)===codigo);
  if (!material) { mensagem('Escolha o material contado.','erro'); return; }
  const linhas = [...$('lotes-contagem').children].map(g=>({
    quantidade:g.querySelector('.qtd-lote').valueAsNumber, lote:g.querySelector('.num-lote').value.trim(), validade:g.querySelector('.val-lote').value
  }));
  if (linhas.some(l=>!Number.isSafeInteger(l.quantidade)||l.quantidade<0)) { mensagem('Informe quantidades inteiras, zero ou maiores.','erro'); return; }
  contagemId ||= crypto.randomUUID();
  contandoAgora = true; $('registrar-contagem').disabled = true; $('registrar-contagem').textContent='Registrando…';
  try {
    const r = await fonte.pedir('contagem',{id:contagemId,codigo,operador:$('contador').value,linhas});
    if (!r.ok) { mensagem(r.mensagem,'erro'); return; }
    const total = linhas.reduce((a,l)=>a+l.quantidade,0);
    mensagem('Contagem registrada: '+numero(total)+' '+unidade(material.unidade)+' de '+material.descricao+(linhas.length>1?' em '+linhas.length+' lotes':'')+'.','acao');
    limparContagem();
    if (consulta) await consulta.catch(()=>{});
    await atualizar().catch(()=>{});
  } catch (erro) {
    mensagem(erro.message+' Toque em Registrar contagem de novo: a mesma contagem não é duplicada.','erro');
  } finally {
    contandoAgora = false; $('registrar-contagem').textContent='Registrar contagem';
    $('registrar-contagem').disabled = !base?.inventarioAtivo;
  }
};

function mostrarInventario() {
  const lista = base.inventarios || [];
  const opcoes = [...lista].sort((a,b)=>b.aberto.localeCompare(a.aberto))
    .map(i=>({codigo:i.id,nome:i.nome+(i.status==='ABERTO'?' (em andamento)':' · '+dataBR(i.aberto.slice(0,10)))}));
  if (!lista.some(i=>i.id===inventarioEscolhido)) inventarioEscolhido = base.inventarioAtivo?.id || opcoes[0]?.codigo || '';
  selecionarPrimeiro($('inventario-sel'), opcoes);
  if (!opcoes.length) $('inventario-sel').replaceChildren(new Option('Nenhum inventário ainda',''));
  $('inventario-sel').value = inventarioEscolhido;
  const ativo = base.inventarioAtivo;
  const escolhido = lista.find(i=>i.id===inventarioEscolhido);
  $('abrir-inventario').hidden = Boolean(ativo);
  $('encerrar-inventario').hidden = !ativo || escolhido?.id !== ativo.id;
  $('contar-agora').hidden = !ativo;
  $('inventario-situacao').textContent = !escolhido ? 'Abra o primeiro inventário para começar as contagens.'
    : escolhido.status==='ABERTO' ? 'Em andamento desde '+dataHoraBR(escolhido.aberto)+'. As contagens aparecem aqui em tempo real.'
    : 'Encerrado em '+dataHoraBR(escolhido.encerrado)+'.';

  const m = medirInventario(base, inventarioEscolhido);
  $('inv-contados').textContent = numero(m.contados);
  $('inv-cobertura').textContent = 'de '+numero(m.catalogo)+' materiais · '+percentual(m.cobertura);
  $('inv-acuracia').textContent = percentual(m.acuracia);
  $('inv-erro').textContent = percentual(m.erro);
  $('inv-divergentes').textContent = numero(m.divergentes)+(m.divergentes===1?' material':' materiais')+' com diferença';
  $('inv-valor').textContent = moeda(m.valorDivergencia);

  const colaboradores = [...new Set(m.itens.map(i=>i.operador||'Não informado'))].sort();
  seletor($('colaborador-inventario'), colaboradores.map(nome=>({codigo:nome,nome})), 'Todos');
  const termo = dobrar($('busca-inventario').value), quem = $('colaborador-inventario').value;
  const filtrados = m.itens.filter(i=>(!$('so-divergentes').checked || !i.correto)
    && (!quem || (i.operador||'Não informado')===quem) && dobrar(i.codigo+' '+i.descricao).includes(termo));
  $('contagem-inventario').textContent = numero(filtrados.length)+' de '+numero(m.contados)+' materiais contados';
  const sinal = n => n>0 ? '+'+numero(n) : numero(n);
  tabela('lista-inventario',['Código','Material','Sistema','Contado','Diferença','Divergência','Lotes e validade','Contado por','Hora','Ajuste'],
    filtrados.map(i=>[i.codigo,i.descricao,numero(i.sistema)+' '+unidade(i.unidade),numero(i.contado),sinal(i.diferenca),
      (i.diferenca>0?'+':'')+percentual(i.percentual),
      i.lotes.map(l=>numero(l.quantidade)+' · '+(l.lote?'lote '+l.lote:'sem lote')+(l.validade?' · val. '+dataBR(l.validade):'')).join('\n'),
      (i.operador||'Não informado')+(i.contagens>1?' (recontado)':''),dataHoraBR(i.data),'']));
  const linhasTabela = $('lista-inventario').querySelectorAll('tbody tr');
  // Coluna de ajuste: caixa de seleção nas divergências ainda não ajustadas.
  const pendentes = new Set(m.itens.filter(i=>!i.correto&&!i.ajustado).map(i=>i.codigo));
  for (const codigo of [...selecionadosAjuste]) if (!pendentes.has(codigo)) selecionadosAjuste.delete(codigo);
  filtrados.forEach((i,n)=>{
    const linha=linhasTabela[n]; if(!linha) return;
    linha.classList.toggle('divergente',!i.correto);
    const celula=linha.lastElementChild;
    if (i.correto) celula.textContent='Confere';
    else if (i.ajustado) { celula.textContent='Ajustado'; celula.className='ajustado'; }
    else {
      const marca=elemento('input'); marca.type='checkbox'; marca.checked=selecionadosAjuste.has(i.codigo);
      marca.setAttribute('aria-label','Ajustar estoque de '+i.descricao);
      marca.onchange=()=>{ marca.checked?selecionadosAjuste.add(i.codigo):selecionadosAjuste.delete(i.codigo); ajusteId=null; resumoAjuste(m); };
      celula.replaceChildren(marca);
    }
  });
  ultimoInventario = m;
  $('ajuste-barra').hidden = !pendentes.size;
  resumoAjuste(m);

  const historico = historicoInventarios(base).filter(h=>h.contados);
  grafo.ranking($('historico-inventario'),historico.map(h=>({nome:h.nome+(h.status==='ABERTO'?' (em andamento)':''),valor:h.acuracia,
    cor:h.acuracia>=95?'var(--verde)':h.acuracia>=80?'var(--azul)':'var(--ambar)'})),'%',null,v=>v.toLocaleString('pt-BR',{maximumFractionDigits:1}),100);
  tabela('colaboradores-inventario',['Colaborador','Materiais contados','Com divergência','Erro'],
    m.operadores.map(o=>[o.nome,o.contados,o.divergentes,percentual(o.erro)]));
}

$('inventario-sel').onchange = ()=>{ inventarioEscolhido=$('inventario-sel').value; selecionadosAjuste.clear(); ajusteId=null; mostrarInventario(); };
for (const id of ['busca-inventario','colaborador-inventario','so-divergentes']) $(id).addEventListener(id==='busca-inventario'?'input':'change', ()=>base && mostrarInventario());
$('contar-agora').onclick = ()=>abrirContagem();
$('abrir-inventario').onsubmit = async evento=>{
  evento.preventDefault();
  const botao = $('abrir-inventario').querySelector('button'); botao.disabled = true;
  try {
    const r = await fonte.pedir('inventario',{acao:'abrir',id:crypto.randomUUID(),nome:$('nome-inventario').value.trim()});
    if (!r.ok) { mensagem(r.mensagem,'erro'); return; }
    inventarioEscolhido = r.id; $('nome-inventario').value='';
    mensagem('Inventário aberto. A equipe já pode contar pelo QR das etiquetas.','acao');
    await atualizar().catch(()=>{});
  } catch (erro) { mensagem(erro.message,'erro'); }
  finally { botao.disabled = false; }
};
$('encerrar-inventario').onclick = async ()=>{
  const ativo = base?.inventarioAtivo;
  if (!ativo || !confirm('Encerrar "'+ativo.nome+'"? Depois disso não será possível registrar novas contagens nele.')) return;
  try {
    const r = await fonte.pedir('inventario',{acao:'encerrar',id:ativo.id});
    if (!r.ok) { mensagem(r.mensagem,'erro'); return; }
    mensagem('Inventário encerrado.','acao');
    await atualizar().catch(()=>{});
  } catch (erro) { mensagem(erro.message,'erro'); }
};

// ===== Ajuste de estoque pelo inventário =====
function resumoAjuste(m) {
  const nomes = base.operadores || [];
  seletor($('responsavel-ajuste'), nomes.map(nome=>({codigo:nome,nome})), 'Selecione seu nome');
  $('campo-responsavel-ajuste').hidden = !nomes.length;
  const itens = m.itens.filter(i=>selecionadosAjuste.has(i.codigo));
  const mais = itens.filter(i=>i.diferenca>0).length, menos = itens.length - mais;
  const valores = itens.map(i=>i.valorDivergencia).filter(v=>v!=null);
  $('resumo-ajuste').textContent = itens.length
    ? numero(itens.length)+(itens.length===1?' material selecionado':' materiais selecionados')+' · '+numero(mais)+' para cima, '+numero(menos)+' para baixo'
      +(valores.length?' · impacto de '+moeda(valores.reduce((a,b)=>a+b,0)):'')+'. O saldo atual recebe a diferença da contagem.'
    : 'Marque na coluna Ajuste os materiais que devem ter o saldo corrigido pela contagem.';
  $('aplicar-ajuste').disabled = ajustando || !itens.length || (nomes.length>0 && !$('responsavel-ajuste').value);
  $('aplicar-ajuste').textContent = ajustando ? 'Ajustando…' : itens.length ? 'Ajustar estoque de '+numero(itens.length) : 'Ajustar estoque';
}
$('responsavel-ajuste').onchange = ()=>ultimoInventario && resumoAjuste(ultimoInventario);
$('marcar-divergentes').onclick = ()=>{
  if (!ultimoInventario) return;
  for (const i of ultimoInventario.itens) if (!i.correto && !i.ajustado) selecionadosAjuste.add(i.codigo);
  ajusteId = null; mostrarInventario();
};
$('aplicar-ajuste').onclick = async ()=>{
  const m = ultimoInventario;
  if (ajustando || !m || !selecionadosAjuste.size) return;
  const itens = m.itens.filter(i=>selecionadosAjuste.has(i.codigo));
  const exemplo = itens.slice(0,5).map(i=>'• '+i.descricao+': '+numero(i.sistema)+' → '+numero(i.contado)+' ('+(i.diferenca>0?'+':'')+numero(i.diferenca)+')').join('\n');
  if (!confirm('Ajustar o estoque de '+itens.length+' material(is)?\n\n'+exemplo+(itens.length>5?'\n…':'')
    +'\n\nA diferença da contagem será aplicada ao saldo atual e registrada como lançamento de ajuste.')) return;
  ajusteId ||= crypto.randomUUID();
  ajustando = true; resumoAjuste(m);
  try {
    const r = await fonte.pedir('ajuste',{id:ajusteId,inventario:inventarioEscolhido,codigos:[...selecionadosAjuste],operador:$('responsavel-ajuste').value});
    if (!r.ok) { mensagem(r.mensagem,'erro'); return; }
    mensagem('Estoque ajustado em '+numero(r.itens)+(r.itens===1?' material':' materiais')+'. O ajuste aparece em Últimos lançamentos.','acao');
    selecionadosAjuste.clear(); ajusteId = null;
    if (consulta) await consulta.catch(()=>{});
    await atualizar().catch(()=>{});
  } catch (erro) {
    mensagem(erro.message+' Clique em Ajustar de novo: o mesmo ajuste não é aplicado duas vezes.','erro');
  } finally { ajustando = false; if (ultimoInventario) resumoAjuste(ultimoInventario); }
};

function situacaoMaterial(p) {
  return p.saldo<=0?['Sem saldo','zerado']:p.cobertura==null?['Sem média de consumo','neutro']
    :p.cobertura<=7?['Crítico · até 7 dias de cobertura','critico']:p.cobertura>90?['Com sobra · acima de 90 dias','sobra']:['Cobertura adequada','normal'];
}
function rotuloTipo(t) { return t==='SAIDA'?'Saída':t==='AJUSTE'?'Ajuste de inventário':'Entrada'; }

// ===== Exportar Excel =====
function exportarExcel() {
  if (!base) return;
  const {de,ate} = periodoConsumo, setor = $('setor-filtro').value, atual = hoje();
  const a = medir(base,{de,ate,setor,referenciaEstoque:periodoReferenciaEstoque(atual)},atual);
  const custos = new Map(a.estoque.map(p=>[p.codigo,p.custo]));
  const arred = v => v==null || !Number.isFinite(v) ? '' : Math.round(v*100)/100;
  const dataHora = d => d ? dataBR(d.slice(0,10))+(d.length>10?' '+d.slice(11,16):'') : '';
  const abas = [];
  abas.push({nome:'Resumo',linhas:[['Item','Valor'],
    ['Gerado em',new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})],
    ['Fonte',rubrica==='demo'?'Demonstração (dados fictícios)':'Planilha Adão'],
    ['Período de consumo',dataBR(de)+' a '+dataBR(ate)],
    ['Setor',$('setor-filtro').selectedOptions[0]?.textContent||'Todos os setores'],
    ['Materiais',a.estoque.length],['Materiais sem saldo',a.estoque.filter(p=>p.saldo<=0).length],
    ['Materiais críticos (até 7 dias)',a.estoque.filter(p=>p.saldo>0&&p.cobertura!=null&&p.cobertura<=7).length],
    ['Valor em estoque (R$)',arred(a.estoque.filter(p=>Number.isFinite(p.custo)).reduce((t,p)=>t+p.custo*p.saldo,0))]]});
  abas.push({nome:'Estoque',linhas:[['Código','Material','Categoria','Unidade','Saldo inicial','Saldo atual','CMD','CMM estimado','Cobertura (dias)','Situação','Custo médio unitário (R$)','Valor em estoque (R$)','Origem do CMD'],
    ...a.estoque.map(p=>[p.codigo,p.descricao,p.categoria,p.unidade,p.inicial,p.saldo,arred(p.cmd),arred(p.cmm),arred(p.cobertura),situacaoMaterial(p)[0],
      Number.isFinite(p.custo)?p.custo:'',Number.isFinite(p.custo)?arred(p.custo*p.saldo):'',p.origemCmd==='referencia'?'Referência de consumo':'Saídas dos últimos 30 dias'])]});
  abas.push({nome:'Consumo por setor',linhas:[['Setor','Código','Material','Unidade','Quantidade','Pedidos','CMD no período','CMM estimado','Custo estimado (R$)'],
    ...a.consumo.map(c=>[c.setor,c.codigo,c.descricao,c.unidade,c.total,c.pedidos,arred(c.cmd),arred(c.cmm),Number.isFinite(custos.get(c.codigo))?arred(c.total*custos.get(c.codigo)):''])]});
  const movs = base.movimentos.filter(m=>{const d=m.data.slice(0,10);return d>=de&&d<=ate&&(!setor||m.setor===setor);})
    .sort((x,y)=>y.data.localeCompare(x.data));
  abas.push({nome:'Movimentos',linhas:[['Data','Tipo','Setor / origem','Código','Material','Unidade','Quantidade','Variação no saldo','Saldo após','Lançado por','Pedido'],
    ...movs.map(m=>[dataHora(m.data),rotuloTipo(m.tipo),m.destino||'',m.codigo,m.descricao,m.unidade,m.quantidade,
      m.variacao??(m.tipo==='SAIDA'?-m.quantidade:m.quantidade),m.saldo??'',m.operador||'',m.pedido])]});
  const inventarioId = inventarioEscolhido || base.inventarioAtivo?.id || (base.inventarios||[]).at(-1)?.id;
  if (inventarioId && (base.inventarios||[]).length) {
    const inv = base.inventarios.find(i=>i.id===inventarioId);
    const m = medirInventario(base,inventarioId);
    abas.push({nome:'Inventário',linhas:[['Inventário','Código','Material','Unidade','Sistema na contagem','Contado','Diferença','Divergência (%)','Situação','Estoque ajustado','Valor da divergência (R$)','Contado por','Contagens','Data da contagem'],
      ...m.itens.map(i=>[inv?.nome||'',i.codigo,i.descricao,i.unidade,i.sistema,i.contado,i.diferenca,arred(i.percentual),i.correto?'Confere':'Divergente',i.ajustado?'Sim':'Não',
        i.valorDivergencia??'',i.operador||'',i.contagens,dataHora(i.data)])]});
    abas.push({nome:'Lotes e validades',linhas:[['Código','Material','Unidade','Lote','Validade','Quantidade','Contado por','Data da contagem'],
      ...m.itens.flatMap(i=>i.lotes.map(l=>[i.codigo,i.descricao,i.unidade,l.lote,l.validade?dataBR(l.validade):'',l.quantidade,i.operador||'',dataHora(i.data)]))]});
    abas.push({nome:'Por colaborador',linhas:[['Colaborador','Materiais contados','Com divergência','Erro (%)'],
      ...m.operadores.map(o=>[o.nome,o.contados,o.divergentes,arred(o.erro)])]});
    abas.push({nome:'Evolução dos inventários',linhas:[['Inventário','Aberto em','Situação','Materiais contados','Acurácia (%)','Erro (%)'],
      ...historicoInventarios(base).map(h=>[h.nome,dataHora(h.aberto),h.status==='ABERTO'?'Em andamento':'Encerrado',h.contados,arred(h.acuracia),arred(h.erro)])]});
  }
  baixarXlsx('HMAPN-'+atual+'.xlsx', abas);
  mensagem('Planilha do Excel gerada com '+abas.length+' abas.','acao');
}
$('exportar-excel').onclick = exportarExcel;
