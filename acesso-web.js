export const painelPublicado = 'https://davilameudd-byte.github.io/hmapn-demo/';
const servicoAdão = 'https://wcisztxwyfnwgyhyzdul.supabase.co';
const chavePublicavelAdão = 'sb_publishable_nFBPOcLw3sjnc7mOcaEsaQ_to-kHTPW';
let clienteAdão;

export const usaLoginWeb = () => location.origin + location.pathname === painelPublicado;

async function autenticarAdão() {
  clienteAdão ??= import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.86.0/+esm')
    .then(({ createClient }) => createClient(servicoAdão, chavePublicavelAdão, {
      auth: { flowType: 'pkce' },
    })).catch(erro => {
      clienteAdão = null;
      throw erro;
    });
  return clienteAdão;
}

async function chamarAdão(supabase, acao, dados = null) {
  const { data, error } = await supabase.functions.invoke('adao', { body: { acao, dados } });
  if (!error) return data;
  const resposta = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
  throw new Error(resposta?.erro || 'Não foi possível acessar o Adão. Confira sua conexão e tente novamente.');
}

export async function recuperarAcessoWeb() {
  const supabase = await autenticarAdão();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) return null;
  const { perfil } = await chamarAdão(supabase, 'perfil');
  return {
    perfil,
    fechar() {},
    async pedir(acao, dados) {
      if (perfil === 'colaborador' && acao === 'base') {
        const catalogo = await chamarAdão(supabase, 'catalogo');
        return { ...catalogo, movimentos: [], atualizado: new Date().toISOString() };
      }
      const resposta = await chamarAdão(supabase, acao, dados);
      if (acao === 'grade' && resposta.ok === false) throw new Error(resposta.mensagem);
      return resposta;
    },
  };
}

export async function entrarWeb() {
  const supabase = await autenticarAdão();
  const material = new URLSearchParams(location.search).get('cod');
  if (material) sessionStorage.setItem('adao-material-apos-login', material);
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: painelPublicado, queryParams: { prompt: 'select_account' } },
  });
  if (error) throw error;
}

export function materialAposLogin() {
  const material = new URLSearchParams(location.search).get('cod') || sessionStorage.getItem('adao-material-apos-login');
  sessionStorage.removeItem('adao-material-apos-login');
  return material;
}

export async function sairWeb() {
  const supabase = await autenticarAdão();
  await supabase.auth.signOut({ scope: 'local' });
  location.replace(painelPublicado);
}
