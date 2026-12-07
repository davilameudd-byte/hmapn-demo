import { createClient } from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3';
import { criarRequisicao } from './requisicao.mjs';
import { abrirPlanilha, lerBase } from './planilha.mjs';
import { cadastrarGrade, LancamentoInvalido, registrar } from './movimentacao.mjs';
import { ajustarEstoque, gerirInventario, registrarContagem } from './inventario.mjs';

const servidor = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const banco = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare:false, max:2, idle_timeout:10 });

Deno.serve(criarRequisicao({
  async identificar(token: string) {
    const { data, error } = await servidor.auth.getUser(token);
    return error ? null : data.user;
  },
  async consultarPerfil(email: string) {
    const { data, error } = await servidor.rpc('adao_perfil', { email_verificado: email });
    if (error) throw error;
    return data;
  },
  async executar({ acao, dados, usuario }: { acao: string, dados: unknown, usuario: string }) {
    if (acao === 'base' || acao === 'catalogo') return lerBase(acao, Deno.env);
    try {
      return await banco.begin(async transacao => {
        await transacao`set local lock_timeout = '10s'`;
        await transacao`select pg_advisory_xact_lock(416656001)`;
        const planilha = await abrirPlanilha(Deno.env, true);
        if (acao === 'pedido') return registrar(planilha, dados, usuario);
        if (acao === 'contagem') return registrarContagem(planilha, dados, usuario);
        if (acao === 'inventario') return gerirInventario(planilha, dados, usuario);
        if (acao === 'ajuste') return ajustarEstoque(planilha, dados, usuario);
        return cadastrarGrade(planilha, dados);
      });
    } catch (erro) {
      if (erro instanceof LancamentoInvalido) return { ok:false, mensagem:erro.message };
      throw erro;
    }
  },
}));
