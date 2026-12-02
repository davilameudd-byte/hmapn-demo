const padrao = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const origemGoogle = /^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/;
export const urlAceita = url => padrao.test(url.trim());

export function ligarDrive(url) {
  const endereco = url.trim();
  if (!urlAceita(endereco)) throw new Error('Use o link /exec do próprio aplicativo HMAPN no Google.');
  const chave = crypto.randomUUID().replaceAll('-','');
  const janela = window.open(endereco + '?pagina=conectar&chave=' + chave, 'hmapn-drive-' + chave, 'popup,width=480,height=380');
  if (!janela) throw new Error('Permita a janela de conexão do Google para continuar.');
  let canal, origem, numero = 0, encerrar;
  const pendentes = new Map();
  const pronto = new Promise((resolver,rejeitar) => {
    const limite = setTimeout(()=>{
      rejeitar(new Error('A conexão não chegou. Confira se a conta Google do HMAPN está aberta e tente novamente.'));
      fechar();
    },45000);
    function receber(evento) {
      const msg = evento.data;
      if (msg?.hmapn !== chave || !origemGoogle.test(evento.origin)) return;
      if (!canal && msg.pronto) {
        try { if (evento.source.top !== janela) return; } catch (_) { return; }
        canal = evento.source;
        origem = evento.origin;
        clearTimeout(limite);
        resolver();
        return;
      }
      if (evento.origin !== origem || evento.source !== canal || !pendentes.has(msg.numero)) return;
      const p = pendentes.get(msg.numero);
      clearTimeout(p.limite);
      pendentes.delete(msg.numero);
      if (msg.erro) p.rejeitar(new Error(msg.erro));
      else p.resolver(msg.resultado);
    }
    window.addEventListener('message', receber);
    encerrar = () => {
      clearTimeout(limite);
      window.removeEventListener('message', receber);
      rejeitar(new Error('Conexão encerrada.'));
      for (const p of pendentes.values()) {
        clearTimeout(p.limite);
        p.rejeitar(new Error('Conexão encerrada.'));
      }
      pendentes.clear();
    };
  });
  function fechar() {
    encerrar?.();
    if (!janela.closed) janela.close();
  }
  async function pedir(acao,dados) {
    await pronto;
    if (janela.closed) throw new Error('A janela do Google foi fechada. Conecte novamente.');
    return new Promise((resolver,rejeitar)=>{
      const id = ++numero;
      const limite = setTimeout(()=>{
        pendentes.delete(id);
        rejeitar(new Error('O Google demorou a responder. Tente novamente.'));
      },25000);
      pendentes.set(id,{resolver,rejeitar,limite});
      canal.postMessage({hmapn:chave,numero:id,acao,dados},origem);
    });
  }
  return {pedir, fechar};
}
