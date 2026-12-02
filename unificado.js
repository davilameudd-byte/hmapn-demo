import { antes, dobrar, hoje, lerGrade, medir, numero } from './logistica.js?v=1';
import { ligarDrive, urlAceita } from './conexao-drive.js?v=1';

const $ = id => document.getElementById(id);
const telas = {
  gestao:['Almoxarifado','Controle logístico'], saidas:['Distribuição','Consumo por setor'],
  estoque:['Materiais','Estoque e grade'], movimentar:['Operação','Entradas e saídas']
};
const capturar = h => { try { return sessionStorage.getItem(h); } catch (_) { return null; } };
const gravar = (h,v) => { try { sessionStorage.setItem(h,v); } catch (_) {} };
let base, fonte, rubrica, consulta, geracao = 0, pagina = 'gestao', tipo = 'SAIDA';
let enviando = false, pendente = null;
let dias = 30;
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

function desenharSerie(serie) {
  const destino = $('serie');
  destino.replaceChildren();
  if (!serie.length) {
    destino.append(elemento('p','Nenhum pedido neste período.'));
    return;
  }
  const max = serie.reduce((n,x)=>Math.max(n,x.entradas,x.saidas),1);
  const legenda = elemento('p','Verde: entradas · Azul: saídas');
  legenda.className='nota legenda';
  destino.append(legenda);
  for (const x of serie) {
    const linha = elemento('div');
    linha.className='grafico-linha';
    const periodo = x.grupo.length===7 ? x.grupo.slice(5)+'/'+x.grupo.slice(0,4) : dataBR(x.grupo);
    linha.append(elemento('span',periodo));
    const col = elemento('div');
    for (const chave of ['entradas','saidas']) {
      const faixa=elemento('div'), trilho=elemento('span'), barra=elemento('i');
      faixa.className='grafico-faixa';
      trilho.className='grafico-trilho';
      barra.className=chave;
      barra.style.width=(100*x[chave]/max)+'%';
      trilho.append(barra);
      const contagem=elemento('span',numero(x[chave]));
      contagem.setAttribute('aria-label',x[chave]+' '+chave);
      faixa.append(trilho,contagem);
      col.append(faixa);
    }
    linha.append(col);
    destino.append(linha);
  }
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
function mostrar() {
  if (!base) return;
  const de=$('de').value, ate=$('ate').value, setor=$('setor-filtro').value;
  if (!de || !ate || de > ate) return;
  const a=medir(base,{de,ate,setor});
  $('total-entradas').textContent=setor?'—':numero(a.entradas);
  $('total-saidas').textContent=numero(a.saidas);
  $('total-linhas').textContent=numero(a.linhas);
  $('total-setores').textContent=numero(a.setores.length);
  $('total-zerados').textContent=numero(a.zerados);
  $('janela-analise').textContent=a.dias
    ? numero(a.dias)+' dias corridos observados, de '+dataBR(a.primeiro)+' a '+dataBR(a.ultimo)+'.'
    : 'Sem histórico no período selecionado para calcular as médias.';
  desenharSerie(a.serie);
  tabela('setores',['Setor','Pedidos','Linhas','Volumes'],a.setores.map(x=>[x.nome,x.pedidos,x.linhas,
    x.volumes.map(([u,n])=>numero(n)+' '+u).join(' · ') || '—']));
  const buscaConsumo=dobrar($('busca-consumo').value);
  tabela('consumo',['Setor','Código','Material','Unidade','Pedidos','Saída acumulada','CMD','CMM estimado'],a.consumo
    .filter(x=>dobrar(x.codigo+' '+x.descricao+' '+x.setor).includes(buscaConsumo))
    .map(x=>[x.setor,x.codigo,x.descricao,unidade(x.unidade),x.pedidos,x.total,numero(x.cmd),numero(x.cmm)]));
  const buscaEstoque=dobrar($('busca-estoque').value);
  tabela('estoque',['Código','Material','Categoria','Unidade','Saldo','CMD geral','Cobertura em dias'],a.estoque
    .filter(x=>dobrar(x.codigo+' '+x.descricao).includes(buscaEstoque))
    .map(x=>[x.codigo,x.descricao,x.categoria,unidade(x.unidade),x.saldo,numero(x.cmd),numero(x.cobertura)]));
  tabela('movimentos',['Data e hora','Tipo','Setor','Material','Quantidade'],a.recentes.map(x=>[
    dataBR(x.data.slice(0,10))+' '+x.data.slice(11,16),x.tipo==='SAIDA'?'Saída':'Entrada',x.destino||'Almoxarifado',
    x.descricao,numero(x.quantidade)+' '+unidade(x.unidade)
  ]));
}
function navegar(nome) {
  pagina=nome;
  const [trilha,titulo]=telas[nome];
  $('trilha').textContent=trilha;
  $('titulo').textContent=titulo;
  document.querySelectorAll('[data-visao]').forEach(s=>s.hidden=s.id!=='visao-'+nome);
  for (const botao of $('menu').querySelectorAll('button')) {
    if (botao.dataset.pagina===nome) botao.setAttribute('aria-current','page');
    else botao.removeAttribute('aria-current');
  }
  $('filtros').hidden=nome==='movimentar';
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
    li.append(elemento('span',(p?.descricao||codigo)+' · '+numero(qtd)+' '+unidade(p?.unidade||'SEM_UNIDADE')),remover);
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
      $('abrir-conexao').textContent=rubrica==='demo'?'Conectar ao Google':'Configurar conexão';
      $('modo').textContent=rubrica==='demo'?'Demonstração':'Google Planilhas';
      $('fonte').textContent=rubrica==='demo'?'Dados fictícios':'Planilha Adão conectada';
      datasAutomaticas();
      mostrar();
      produtos();
      exibirCarrinho();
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
    {codigo:'D-103',descricao:'Máscara de demonstração',categoria:'EPI',unidade:'UN',inicial:120,saldo:120}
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
  const exemplos=[['A','D-101',6,3],['B','D-102',9,2],['A','D-102',7,1],['C','D-103',22,0],['B','D-101',2,0]];
  exemplos.forEach(([setor,codigo,quantidade,dias],i)=>pedido({id:'DEMO-'+i,tipo:'SAIDA',setor,itens:[{codigo,quantidade}]},antes(hoje(),dias)));
  pedido({id:'DEMO-ENT',tipo:'ENTRADA',setor:'',itens:[{codigo:'D-103',quantidade:30}]},antes(hoje(),2));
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
  catch (_) { if (modo!=='demo'&&!$('conexao').open) $('conexao').showModal(); }
}
function abrirConexao() {
  if (enviando || pendente) { mensagem('Conclua a confirmação do pedido antes de mudar de conexão.','erro');return; }
  $('url-drive').value=capturar('hmapn-link-drive')||'';
  $('conexao').showModal();
}

for (const id of ['abrir-conexao','conectar-inicio']) $(id).onclick=abrirConexao;
$('fechar-conexao').onclick=()=>$('conexao').close();
$('conectar-form').onsubmit=evento=>{
  evento.preventDefault();
  const link=$('url-drive').value.trim();
  try {
    const nova=ligarDrive(link);
    gravar('hmapn-link-drive',link);
    $('conexao').close();
    iniciar(nova,'drive');
  } catch(erro) {
    $('conexao').close();
    mensagem(erro.message,'erro');
  }
};
$('abrir-exemplo').onclick=()=>iniciar(criarExemplo(),'demo');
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
setInterval(()=>{if(!document.hidden && fonte) atualizar().catch(()=>{});},15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden && fonte) atualizar().catch(()=>{});});
