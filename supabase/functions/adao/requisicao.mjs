import { podeExecutar } from './permissoes.mjs';

const origemPainel = 'https://davilameudd-byte.github.io';

export function criarRequisicao({ identificar, consultarPerfil, executar }) {
  return async request => {
    const origem = request.headers.get('origin');
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (origem === origemPainel) {
      headers['Access-Control-Allow-Origin'] = origemPainel;
      headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info';
    }
    const responder = (status, valor) => Response.json(valor, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return responder(405, { erro: 'Método inválido.' });
    if (origem && origem !== origemPainel) return responder(403, { erro: 'Origem não autorizada.' });

    try {
      const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') || '')?.[1];
      if (!token) return responder(401, { erro: 'Entre com a conta autorizada.' });
      const identidade = await identificar(token);
      if (!identidade?.email || !identidade.email_confirmed_at) {
        return responder(401, { erro: 'Entre com uma conta de e-mail verificada.' });
      }
      const perfil = await consultarPerfil(identidade.email);
      if (!podeExecutar(perfil, 'perfil')) return responder(403, { erro: 'Conta sem acesso ao Adão.' });

      const entrada = await request.json().catch(() => null);
      if (!entrada || typeof entrada.acao !== 'string') return responder(400, { erro: 'Pedido inválido.' });
      if (!podeExecutar(perfil, entrada.acao)) return responder(403, { erro: 'Operação não autorizada para esta conta.' });
      if (entrada.acao === 'perfil') return responder(200, { perfil });

      const resposta = await executar({ acao: entrada.acao, dados: entrada.dados, usuario: identidade.email });
      return responder(200, resposta);
    } catch {
      return responder(503, { erro: 'Não foi possível consultar o Adão agora. Tente novamente.' });
    }
  };
}
