const padrao = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export const urlAceita = url => padrao.test(url.trim());

export function driveDireto() {
  return {
    fechar() {},
    pedir(acao, dados = null) {
      return new Promise((resolver, rejeitar) => {
        const ponte = window.google?.script?.run;
        if (!ponte) {
          rejeitar(new Error('Abra o painel pelo aplicativo do Google para consultar a Planilha Adão.'));
          return;
        }
        ponte.withSuccessHandler(resolver)
          .withFailureHandler(erro => rejeitar(new Error(erro.message || 'Falha ao consultar o Google.')))
          .executarNoGitHub(acao, dados);
      });
    }
  };
}
