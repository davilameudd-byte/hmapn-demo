/**
 * HMAPN · Encaminhamento do antigo Apps Script para o programa oficial.
 *
 * Por que existe: o site do GitHub (com Supabase) passou a ser o ÚNICO caminho que grava na Planilha Adão.
 * Dois programas gravando ao mesmo tempo podiam deixar saldo errado, porque um não enxerga a trava do outro.
 *
 * Como usar no editor do Apps Script (projeto "HMAPN · Gestão operacional com acesso individual"):
 *  1. Antes de tudo, em Implantar > Gerenciar implantações, anote a versão atual (para poder voltar).
 *  2. Crie um arquivo novo chamado Encaminhar.gs e cole este conteúdo.
 *  3. No arquivo onde está a função doGet atual, renomeie-a para doGetAntigo (assim só esta doGet vale).
 *  4. Implantar > Gerenciar implantações > editar a implantação atual > Nova versão > Implantar.
 *     O endereço /exec continua o mesmo, então QR e favoritos antigos passam a abrir o site oficial.
 */
const HMAPN_OFICIAL = 'https://davilameudd-byte.github.io/hmapn-demo/';

function doGet(e) {
  const cod = e && e.parameter && e.parameter.cod ? String(e.parameter.cod).slice(0, 64) : '';
  const destino = HMAPN_OFICIAL + (cod ? '?cod=' + encodeURIComponent(cod) : '');
  const seguro = destino.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<body style="font-family:Segoe UI,Arial,sans-serif;background:#0b2036;color:#e8f1f8;display:grid;place-items:center;min-height:90vh;text-align:center">'
    + '<div><h1 style="font-size:22px">O HMAPN mudou de endereço</h1>'
    + '<p>Os lançamentos agora são feitos no programa oficial.</p>'
    + '<p><a target="_top" href="' + seguro + '" style="display:inline-block;padding:12px 20px;background:#2f6fb0;color:#fff;border-radius:10px;text-decoration:none;font-weight:600">'
    + (cod ? 'Abrir a ficha do material ' + seguro.split('cod=')[1] : 'Abrir o HMAPN') + '</a></p></div>'
    + '<script>try{window.top.location.replace(' + JSON.stringify(destino) + ')}catch(_){}</script>';
  return HtmlService.createHtmlOutput(html)
    .setTitle('HMAPN')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
