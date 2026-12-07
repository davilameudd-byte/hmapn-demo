import { catalogoOperacional } from './permissoes.mjs';
import { lerOperadores } from './movimentacao.mjs';

const codificar = valor => btoa(String.fromCharCode(...new TextEncoder().encode(valor)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const codificarBytes = origem => btoa(String.fromCharCode(...new Uint8Array(origem)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

export async function tokenGoogle(env, escrita = false) {
  const credencial = JSON.parse(env.get('ADAO_GOOGLE_SERVICE_ACCOUNT') || 'null');
  if (!credencial?.client_email || !credencial.private_key) throw new Error('Planilha não configurada.');
  const url = 'https://oauth2.googleapis.com/token';
  const agora = Math.floor(Date.now() / 1000);
  const cabecalho = codificar(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = codificar(JSON.stringify({
    iss: credencial.client_email,
    scope: escrita ? 'https://www.googleapis.com/auth/spreadsheets' : 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: url, iat: agora, exp: agora + 300,
  }));
  const pem = credencial.private_key.replace(/-----[^-]+-----|\s/g, '');
  const segredo = Uint8Array.from(atob(pem), letra => letra.charCodeAt(0));
  const chave = await crypto.subtle.importKey('pkcs8', segredo, {
    name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256',
  }, false, ['sign']);
  const conteudo = `${cabecalho}.${payload}`;
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(conteudo));
  const resposta = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${conteudo}.${codificarBytes(assinatura)}`,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!resposta.ok) throw new Error('Falha ao obter acesso ao Google.');
  return (await resposta.json()).access_token;
}

export async function abrirPlanilha(env, escrita = false) {
  const id = env.get('ADAO_PLANILHA_ID');
  if (!id || !/^[\w-]+$/.test(id)) throw new Error('Planilha não configurada.');
  const token = await tokenGoogle(env, escrita);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${id}`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  return {
    async ler(ranges) {
      const busca = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
      for (const range of ranges) busca.append('ranges', range);
      const resposta = await fetch(`${url}/values:batchGet?${busca}`, { headers, signal: AbortSignal.timeout(12000) });
      if (!resposta.ok) throw new Error('Falha ao consultar a planilha.');
      const { valueRanges } = await resposta.json();
      return valueRanges.map(({ values }) => values || []);
    },
    // Abas opcionais (como Operadores) podem ainda não existir: devolvem lista vazia.
    async lerOpcional(range) {
      try { return (await this.ler([range]))[0]; } catch { return []; }
    },
    async gravar(requests) {
      // O batchUpdate é atômico: se o tempo esgotar depois de gravar, reenviar o mesmo pedido devolve o resultado salvo.
      const resposta = await fetch(`${url}:batchUpdate`, {
        method: 'POST', headers, body: JSON.stringify({ requests }), signal: AbortSignal.timeout(20000),
      });
      if (!resposta.ok) throw new Error('Falha ao gravar na planilha.');
    },
  };
}

export async function lerBase(acao, env) {
  const completo = acao === 'base';
  const ranges = ['Produtos!A2:F', 'Setores!A2:B'];
  if (completo) ranges.push('Movimentos!A2:P', "'Referência de consumo'!A2:H");
  const planilha = await abrirPlanilha(env);
  const [[materiais, cadastroSetores, historico = [], consumo = []], operadores] = await Promise.all([
    planilha.ler(ranges), lerOperadores(planilha),
  ]);
  const referencias = new Map(consumo.map(r => [String(r[0]), r]));
  const produtos = materiais.filter(r => r[0]).map(([codigo, descricao, categoria, unidade, inicial, saldo]) => {
    const ref = referencias.get(String(codigo));
    const numero = indice => ref?.[2] === unidade && Number.isFinite(ref?.[indice]) ? ref[indice] : null;
    return { codigo: String(codigo), descricao, categoria, unidade, inicial, saldo,
      custo: numero(7), cmdReferencia: numero(3) };
  });
  const setores = cadastroSetores.filter(r => r[0]).map(([codigo, nome]) => ({ codigo: String(codigo), nome }));
  if (!completo) return catalogoOperacional(produtos, setores, operadores);
  const movimentos = historico.filter(r => r[0]).map(([
    id, pedido, serial, tipo, setor, destino, codigo, descricao, categoria, unidade, quantidade, , , saldo, , operador,
  ]) => ({
    id, pedido, data: new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 19),
    tipo, setor: setor || '', destino: destino || '', codigo: String(codigo), descricao, categoria, unidade, quantidade, saldo,
    operador: operador || '',
  }));
  return { produtos, setores, operadores, movimentos, atualizado: new Date().toISOString() };
}

}
