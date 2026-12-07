const DIA = 86400000;
const diaMs = s => Date.parse(s + 'T00:00:00Z');
export const formato = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
export const numero = n => n == null ? '—' : formato.format(n);
export const dobrar = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function hoje() {
  const f = new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'});
  const p = Object.fromEntries(f.formatToParts(new Date()).map(x=>[x.type,x.value]));
  return p.year + '-' + p.month + '-' + p.day;
}

export function antes(dia, dias) {
  return new Date(diaMs(dia) - dias * DIA).toISOString().slice(0,10);
}

function intervaloObservado(inicio, de, ate, dataAtual) {
  const primeiro = inicio && inicio > de ? inicio : de;
  const ultimo = ate < dataAtual ? ate : dataAtual;
  const dias = inicio && primeiro <= ultimo ? Math.round((diaMs(ultimo) - diaMs(primeiro)) / DIA) + 1 : 0;
  return {primeiro,ultimo,dias};
}

export function medir(base, {de, ate, setor, referenciaEstoque = {de,ate}}, dataAtual = hoje()) {
  const inicio = base.movimentos.reduce((d, m) => !d || m.data.slice(0,10) < d ? m.data.slice(0,10) : d, '');
  const {primeiro,ultimo,dias} = intervaloObservado(inicio,de,ate,dataAtual);
  const referencia = intervaloObservado(inicio,referenciaEstoque.de,referenciaEstoque.ate,dataAtual);
  const porSetor = new Map(), consumo = new Map(), usoGeral = new Map(), solicitados = new Map();
  const entradas = new Set(), saidas = new Set(), serie = new Map();
  const pedidosSerie = new Set(), recentes = [];
  let linhas = 0;
  for (const m of base.movimentos) {
    const dia = m.data.slice(0,10);
    const ehSaida = m.tipo === 'SAIDA';
    if (ehSaida && dia >= referencia.primeiro && dia <= referencia.ultimo) {
      const chaveMaterial = JSON.stringify([m.codigo, m.unidade]);
      usoGeral.set(chaveMaterial, (usoGeral.get(chaveMaterial) || 0) + m.quantidade);
    }
    if (dia < de || dia > ultimo) continue;
    if (setor && (!ehSaida || m.setor !== setor)) continue;
    const grupo = dias > 45 ? dia.slice(0,7) : dia;
    if (!serie.has(grupo)) serie.set(grupo, {grupo, entradas:0, saidas:0});
    if (!pedidosSerie.has(m.pedido)) {
      serie.get(grupo)[ehSaida?'saidas':'entradas']++;
      pedidosSerie.add(m.pedido);
    }
    recentes.push(m);
    if (!ehSaida) {
      entradas.add(m.pedido);
      continue;
    }
    linhas++;
    saidas.add(m.pedido);
    const material = solicitados.get(m.codigo) || {codigo:m.codigo, descricao:m.descricao, pedidos:new Set()};
    material.pedidos.add(m.pedido);
    solicitados.set(m.codigo, material);
    if (!porSetor.has(m.setor)) porSetor.set(m.setor, {codigo:m.setor, nome:m.destino, pedidos:new Set(), linhas:0, volumes:new Map()});
    const s = porSetor.get(m.setor);
    s.pedidos.add(m.pedido);
    s.linhas++;
    if (m.unidade && m.unidade !== 'SEM_UNIDADE') s.volumes.set(m.unidade,(s.volumes.get(m.unidade)||0)+m.quantidade);
    const chave = JSON.stringify([m.setor,m.codigo,m.unidade]);
    if (!consumo.has(chave)) consumo.set(chave, {codigo:m.codigo, descricao:m.descricao, unidade:m.unidade, setor:m.destino, setorCodigo:m.setor, pedidos:new Set(), total:0});
    const item = consumo.get(chave);
    item.total += m.quantidade;
    item.pedidos.add(m.pedido);
  }
  const estoque = base.produtos.map(p=>{
    const total = usoGeral.get(JSON.stringify([p.codigo,p.unidade])) || 0;
    // CMD: referência da planilha quando existe; senão, as saídas dos últimos 30 dias. CMM é sempre CMD × 30.
    const historico = referencia.dias ? total/referencia.dias : null;
    const cmd = Number.isFinite(p.cmdReferencia) ? p.cmdReferencia : historico;
    const cmm = cmd == null ? null : cmd*30;
    return {...p,cmd,cmm,origemCmd:Number.isFinite(p.cmdReferencia)?'referencia':'historico',cobertura:cmd>0 ? p.saldo/cmd : null};
  });
  return {
    dias, primeiro, ultimo, entradas:entradas.size, saidas:saidas.size, linhas,
    zerados:estoque.filter(p=>p.saldo<=0).length, estoque,
    solicitados:[...solicitados.values()].map(p=>({...p,pedidos:p.pedidos.size})).sort((a,b)=>b.pedidos-a.pedidos || a.descricao.localeCompare(b.descricao,'pt-BR')),
    setores:[...porSetor.values()].map(s=>({...s,pedidos:s.pedidos.size,volumes:[...s.volumes]})).sort((a,b)=>b.pedidos-a.pedidos),
    consumo:[...consumo.values()].map(x=>({...x,pedidos:x.pedidos.size,cmd:dias?x.total/dias:null,cmm:dias?x.total/dias*30:null})).sort((a,b)=>b.pedidos-a.pedidos || a.descricao.localeCompare(b.descricao,'pt-BR')),
    serie:[...serie.values()].sort((a,b)=>a.grupo.localeCompare(b.grupo)),
    recentes:recentes.sort((a,b)=>b.data.localeCompare(a.data)).slice(0,30)
  };
}

export function lerGrade(texto) {
  const registro = linha => linha.split(linha.includes(';') ? ';' : '\t').map(c=>c.trim());
  const linhas = texto.trim().split(/\r?\n/).filter(l=>l.trim());
  if (linhas.length && dobrar(registro(linhas[0])[0]) === 'codigo') linhas.shift();
  const vistos = new Set();
  const grade = linhas.map((linha, i)=>{
    const [codigo, qtd, descricao, unidade, categoria] = registro(linha);
    if (!codigo || !/^\d+$/.test(qtd || '') || !Number.isSafeInteger(Number(qtd)) || vistos.has(codigo)) {
      throw new Error('Confira o código e a quantidade inteira da linha ' + (i+1) + '. Cada código deve aparecer uma vez.');
    }
    vistos.add(codigo);
    return {codigo,quantidade:Number(qtd),descricao,unidade,categoria};
  });
  if (!grade.length || grade.length>2000) throw new Error('Informe de 1 a 2.000 materiais.');
  return grade;
}
