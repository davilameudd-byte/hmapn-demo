import { antes, dobrar, hoje, lerGrade, medir, numero } from './logistica.js?v=2';
import { graficos } from './graficos.js?v=2';
import { driveDireto, urlAceita } from './conexao-drive.js?v=2';
import { entrarWeb, materialAposLogin, recuperarAcessoWeb, sairWeb, usaLoginWeb } from './acesso-web.js?v=1';

const $ = id => document.getElementById(id);
const grafo = graficos(numero);
const hospedado = document.documentElement.dataset.hmapnHospedado === 'sim';
const telas = {
  gestao:['Almoxarifado','Controle logístico'], saidas:['Distribuição','Consumo por setor'],
  etiquetas:['Materiais','Gerador de etiquetas'], estoque:['Almoxarifado','Controle de materiais'], movimentar:['Operação','Entradas e saídas']
};
const capturar = h => { try { return sessionStorage.getItem(h); } catch (_) { return null; } };
const gravar = (h,v) => { try { sessionStorage.setItem(h,v); } catch (_) {} };
let base, fonte, rubrica, consulta, geracao = 0, pagina = 'gestao', tipo = 'SAIDA';
let enviando = false, pendente = null;
let dias = 30;
let codigoLido = '', estoqueVisivel = [];
const carrinho = new Map();
const unidade = u => u === 'SEM_UNIDADE' ? 'Sem unidade' : u;
const relogio = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',timeStyle:'medium'});
const dataBR = d => d.split('-').reverse().join('/');
const fonteInicial = new URLSearchParams(location.hash.slice(1)).get('conectar');
if (fonteInicial && urlAceita(fonteInicial)) {
  gravar('hmapn-link-drive',fonteInicial);
  history.replaceState(null,'',location.pathname + location.search);
}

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
function pares(lo,hi) {
  $('de').value=lo;
  $('ate').value=hi;
}
function datasAutomaticas() {
  if (dias) { const atual=hoje(); pares(antes(atual,dias-1),atual); }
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
let gruposEstoque = {}, grupoAberto;

function mostrarDetalheEstoque() {
  const termo = dobrar($('busca-detalhe-estoque').value.trim());
  const materiais = gruposEstoque[grupoAberto].filter(p=>
    dobrar(p.codigo+' '+p.descricao+' '+p.categoria).includes(termo));
  $('contagem-detalhe-estoque').textContent=numero(materiais.length)+' de '+numero(gruposEstoque[grupoAberto].length)+' materiais';
  tabela('lista-detalhe-estoque',[
    'Código','Material','Categoria','Unidade','Saldo inicial','Saldo atual',
    'Custo médio unitário','Valor em estoque','CMD','CMM estimado','Cobertura (dias)'
  ],materiais.map(p=>[
    p.codigo,p.descricao,p.categoria,unidade(p.unidade),numero(p.inicial),numero(p.saldo),
    Number.isFinite(p.custo)?custoUnitario.format(p.custo):'—',
    Number.isFinite(p.custo)?moeda(p.custo*p.saldo):'—',
    numero(p.cmd),numero(p.cmm),numero(p.cobertura)
  ]));
}
for (const cartao of document.querySelectorAll('[data-estoque]')) {
  cartao.onclick=()=>{
    grupoAberto=cartao.dataset.estoque;
    $('titulo-detalhe-estoque').textContent=cartao.querySelector('span').textContent;
    $('busca-detalhe-estoque').value='';
    mostrarDetalheEstoque();
    $('lista-detalhe-estoque').scrollTo(0,0);
    $('detalhe-estoque').showModal();
  };
}
$('busca-detalhe-estoque').oninput=mostrarDetalheEstoque;

function mostrar() {
  if (!base) return;
  const de=$('de').value, ate=$('ate').value, setor=$('setor-filtro').value;
  if (!de || !ate || de > ate) return;
  const a=medir(base,{de,ate,setor});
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
  $('janela-analise').textContent=dataBR(de)+' a '+dataBR(ate);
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

}
function navegar(nome) {
  if (fonte?.perfil === 'colaborador' && nome !== 'movimentar') return;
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
  $('filtros').hidden=nome==='movimentar'||nome==='etiquetas';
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
  $('confirmar').disabled=enviando||(!pendente&&(!carrinho.size||(tipo==='SAIDA'&&!$('destino').value)));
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
      $('inicio').hidden=true;
      $('app').hidden=false;
      $('abrir-conexao').hidden=hospedado;
      $('modo').textContent=rubrica==='demo'?'Demonstração':'Google Planilhas';
      $('fonte').textContent=rubrica==='demo'?'Dados fictícios':'Planilha Adão conectada';
      datasAutomaticas();
      mostrar();
      produtos();
      if(!$('carrinho').querySelector('input'))exibirCarrinho();
      if (!$('status').classList.contains('acao')) mensagem(rubrica==='demo'
        ? 'Demonstração com dados fictícios. Os lançamentos ficam nesta aba.'
        : 'Drive atualizado às '+relogio.format(new Date(base.atualizado)));
    } catch (erro) {
      if (ciclo===geracao) mensagem(erro.message,'erro');
      throw erro;
    } finally {
      if (ciclo===geracao) consulta=null;
    }
  })();
  return consulta;
}

function criarExemplo() {
  const p=[
    {codigo:'D-101',descricao:'Luva de demonstração',categoria:'EPI',unidade:'CX',inicial:52,saldo:52},
    {codigo:'D-102',descricao:'Gaze de demonstração',categoria:'Curativos',unidade:'PCT',inicial:80,saldo:80},
    {codigo:'D-103',descricao:'Máscara de demonstração',categoria:'EPI',unidade:'UN',inicial:120,saldo:120},
    {codigo:'D-104',descricao:'Esparadrapo de demonstração',categoria:'Curativos',unidade:'UN',inicial:20,saldo:20},
    {codigo:'D-105',descricao:'Seringa de demonstração',categoria:'Assistencial',unidade:'CX',inicial:18,saldo:18},
    {codigo:'D-106',descricao:'Atadura de demonstração',categoria:'Curativos',unidade:'PCT',inicial:40,saldo:40},
    {codigo:'D-107',descricao:'Touca de demonstração',categoria:'EPI',unidade:'PCT',inicial:36,saldo:36}
  ];
  const setores=[{codigo:'A',nome:'Setor A'},{codigo:'B',nome:'Setor B'},{codigo:'C',nome:'Setor C'}];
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
        data:dia+'T12:00:00',tipo:dados.tipo,setor:dados.setor,destino:setores.find(s=>s.codigo===dados.setor)?.nome||''});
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
  exemplos.forEach(([setor,codigo,quantidade,dias],i)=>pedido({id:'DEMO-'+i,tipo:'SAIDA',setor,itens:[{codigo,quantidade}]},antes(hoje(),dias)));
  pedido({id:'DEMO-ENT',tipo:'ENTRADA',setor:'',itens:[{codigo:'D-103',quantidade:30}]},antes(hoje(),2));
  pedido({id:'DEMO-ENT-2',tipo:'ENTRADA',setor:'',itens:[{codigo:'D-102',quantidade:16}]},antes(hoje(),5));
  return {
    fechar(){},
    async pedir(acao,dados) {
      if(acao==='base') return {produtos:p,setores,movimentos,atualizado:new Date().toISOString()};
      if(acao==='pedido') return pedido(dados);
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
    botao.hidden = nova.perfil === 'colaborador' && botao.dataset.pagina !== 'movimentar';
  }
  $('abrir-exemplo').hidden = hospedado || Boolean(nova.perfil);
  $('sair-web').hidden = !nova.perfil;
  if (nova.perfil === 'colaborador') navegar('movimentar');
  rubrica=modo;
  base=null;
  $('app').hidden=true;
  $('inicio').hidden=false;
  $('modo').textContent='Conectando';
  $('fonte').textContent='Google Planilhas';
  carrinho.clear();
  pendente=null;
  mensagem(modo==='demo'?'Carregando demonstração…':'Aguardando a conexão com o Google…');
  try { await atualizar(); }
  catch (_) { if (!hospedado && modo!=='demo'&&!nova.perfil&&!$('conexao').open) $('conexao').showModal(); }
}
function abrirConexao() {
  if (enviando || pendente) { mensagem('Conclua a confirmação do pedido antes de mudar de conexão.','erro');return; }
  if (hospedado) { atualizar().catch(()=>{});return; }
  if (usaLoginWeb()) {
    if (fonte?.perfil) atualizar().catch(()=>{});
    else entrarWeb().catch(erro=>mensagem(erro.message,'erro'));
    return;
  }
  const guardado = capturar('hmapn-link-drive');
  if (guardado && urlAceita(guardado)) {
    location.assign(guardado+'?pagina=indicadores');
    return;
  }
  $('url-drive').value='';
  $('url-drive').setCustomValidity('');
  $('conexao').showModal();
}

for (const id of ['abrir-conexao','conectar-inicio']) $(id).onclick=abrirConexao;
$('fechar-conexao').onclick=()=>$('conexao').close();
$('conectar-form').onsubmit=evento=>{
  evento.preventDefault();
  const link=$('url-drive').value.trim();
  if (!urlAceita(link)) { $('url-drive').setCustomValidity('Use o link /exec do aplicativo HMAPN.'); $('url-drive').reportValidity(); return; }
  gravar('hmapn-link-drive',link);
  location.assign(link+'?pagina=indicadores');
};
$('url-drive').oninput=()=> $('url-drive').setCustomValidity('');
$('abrir-exemplo').onclick=()=>iniciar(criarExemplo(),'demo');
$('sair-web').onclick=()=>{
  if (enviando || pendente) { mensagem('Conclua a confirmação do pedido antes de sair.','erro');return; }
  sairWeb().catch(erro=>mensagem(erro.message,'erro'));
};
$('menu').onclick=evento=>{const botao=evento.target.closest('[data-pagina]');if (botao) navegar(botao.dataset.pagina);};
$('filtros').onsubmit=evento=>{
  evento.preventDefault();
  if($('de').value>$('ate').value){mensagem('A data inicial deve ser anterior ou igual à final.','erro');return;}
  mostrar();
};
$('setor-filtro').onchange=mostrar;
for(const id of ['de','ate']) $(id).oninput=()=>{dias=0;};
document.querySelectorAll('[data-dias]').forEach(btn=>btn.onclick=()=>{dias=Number(btn.dataset.dias);datasAutomaticas();mostrar();});
for(const id of ['busca-consumo','busca-estoque']) $(id).oninput=mostrar;
$('material-estoque').onchange=()=>indicadoresEstoque(estoqueVisivel);

$('busca-produto').oninput=produtos;
$('produto').onchange=exibirSaldo;
$('destino').onchange=exibirCarrinho;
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
  pendente ||= {id:crypto.randomUUID(),tipo,setor:tipo==='SAIDA'?$('destino').value:'',itens:[...carrinho].map(([codigo,quantidade])=>({codigo,quantidade}))};
  enviando=true;
  exibirCarrinho();
  try {
    const r=await fonte.pedir('pedido',pendente);
    pendente=null;
    if (!r.ok) { mensagem(r.mensagem,'erro');return; }
    carrinho.clear();
    mensagem((tipo==='SAIDA'?'Saída':'Entrada')+' registrada. '+numero(r.itens)+' materiais no pedido.','acao');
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
if (hospedado) {
  $('abrir-exemplo').hidden=true;
  $('abrir-conexao').textContent='Atualizar dados';
  $('conectar-inicio').textContent='Tentar novamente';
  iniciar(driveDireto(), 'drive');
} else if (usaLoginWeb()) {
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
      return;
    }
    await iniciar(acesso, 'web');
    const material = materialAposLogin();
    if (base && acesso.perfil === 'gestor' && material) abrirFicha(material);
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
    $('ficha-et').textContent='Código não encontrado na base: '+codigoLido;
    return;
  }
  const folha=$('ficha-et');
  folha.replaceChildren();
  gerarFolha(estoque);
  if(!document.body.classList.contains('leitura-qr'))return;
  if (!p) {folha.textContent='Nenhum material encontrado.';return;}
  const saida=base.movimentos.reduce((ultima,m)=>String(m.codigo)===String(p.codigo)&&m.tipo==='SAIDA'&&(!ultima||m.data>ultima.data)?m:ultima,null);
  const etiqueta=elemento('article');
  etiqueta.className='etiqueta-impressa';
  etiqueta.append(elemento('small','HMAPN · Almoxarifado'),elemento('h2',p.descricao),elemento('strong',p.codigo+' · '+p.categoria));
  const foto=fotosHmapn[String(p.codigo)];
  if(foto){
    const img=elemento('img');img.className='foto-material';img.alt='Foto de '+p.descricao;
    img.src='https://raw.githubusercontent.com/davilameudd-byte/qrcode_hma/fe0633f47a042752e0e5971006d7d71165f14c5d/fotos/'+encodeURIComponent(foto);
    img.onerror=()=>img.remove();etiqueta.append(img);
  }
  const inteiro = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
  const numeroFicha = n => n == null ? '—' : n > 0 && n < 1 ? '< 1' : inteiro.format(n);
  const u=unidade(p.unidade);
  for(const linha of ['Saldo atual · '+numeroFicha(p.saldo)+' '+u,'CMD · '+numeroFicha(p.cmd)+' '+u+'/dia','CMM estimado · '+numeroFicha(p.cmm)+' '+u+'/30 dias','Saldo em dias · '+(p.cobertura==null?'Sem média':numeroFicha(p.cobertura)+' dias'),'Última saída · '+(saida?dataBR(saida.data.slice(0,10))+' '+saida.data.slice(11,16)+' · '+numeroFicha(saida.quantidade)+' '+unidade(saida.unidade)+' · '+saida.destino:'Sem registro'),('cmdReferencia' in p ? 'Fonte das médias · CONSUMO.xls' : 'Período das médias · '+dataBR($('de').value)+' a '+dataBR($('ate').value))]) etiqueta.append(elemento('div',linha));
  folha.append(etiqueta);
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
  const url=new URL(hospedado?document.documentElement.dataset.painelUrl:location.href);
  url.hash='';url.search='';if(hospedado)url.searchParams.set('pagina','indicadores');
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
  navegar('etiquetas');
  document.body.classList.add('leitura-qr');
  $('apenas-qr').hidden=false;
  if(base)mostrar();
  $('titulo').textContent='Ficha do material';
  if(!hospedado && !base) iniciar(criarExemplo(),'demo');
  $('ficha-et').scrollIntoView({block:'center'});
}
if(hospedado) google.script.url.getLocation(loc=>abrirFicha(loc.parameter.cod));
else if(!usaLoginWeb()) abrirFicha(new URLSearchParams(location.search).get('cod'));
