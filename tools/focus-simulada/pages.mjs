/** Páginas da Focus simulada: o painel (o que o Comandou mandou), o DANFE e a consulta pública. */
import { CENTS_RULES, MODES, esc } from './sim.mjs';
import { SEFAZ_MODES } from './sefaz.mjs';

const brl = (cents) => (cents / 100).toFixed(2).replace('.', ',');
const STATUS = {
  autorizado: 'Autorizada',
  processando_autorizacao: 'Processando',
  erro_autorizacao: 'Recusada',
  cancelado: 'Cancelada',
};
const CENTS_TEXT = {
  recusar: 'recusada (NCM inexistente)',
  demorar: 'demora e autoriza',
  contingencia: 'contingência offline',
  'cair-duas-vezes': 'Focus cai 2 vezes e depois autoriza',
  'recusar-cpf': 'recusada (CPF inválido)',
};

const CSS = `
:root{--o:#f26b1d;--bg:#fafaf9;--ink:#1c1917;--mut:#78716c;--line:#e7e5e4}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:1080px;margin:0 auto;padding:28px 20px 60px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px}
.mut{color:var(--mut)}.tag{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:600;background:#f5f5f4}
.tag.autorizado{background:#dcfce7;color:#166534}.tag.erro_autorizacao{background:#fee2e2;color:#991b1b}
.tag.cancelado{background:#e7e5e4;color:#44403c}.tag.processando_autorizacao{background:#fef3c7;color:#92400e}
.tag.offline{background:#ffedd5;color:#9a3412}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
label.opt{display:flex;gap:8px;align-items:flex-start;padding:6px 0;cursor:pointer}
button{font:inherit;border:1px solid var(--line);background:#fff;border-radius:8px;padding:7px 12px;cursor:pointer}
button.pri{background:var(--o);border-color:var(--o);color:#fff;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--mut);font-weight:600;text-transform:uppercase;letter-spacing:.03em}
code{font:12px ui-monospace,monospace;background:#f5f5f4;padding:1px 4px;border-radius:4px}
a{color:#c2410c}.warn{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:10px 14px;margin:14px 0}
`;

/** Pedaço do painel da SEFAZ simulada (emissor próprio do Comandou). */
function sefazPanel(sefaz) {
  if (!sefaz) return '';
  const modes = Object.entries(SEFAZ_MODES)
    .map(
      ([k, v]) =>
        `<label class="opt"><input type="radio" name="mode" value="${k}" ${sefaz.mode === k ? 'checked' : ''}> <span>${esc(v)}</span></label>`,
    )
    .join('');
  return `<h2>SEFAZ simulada (emissor próprio)</h2>
<p class="mut" style="margin-top:-4px">Atende o emissor próprio do Comandou com <code>SEFAZ_SIMULADA_URL</code> apontando para este endereço. Os mesmos atalhos de centavos valem aqui (,92 autoriza sem responder; ,93 para a SEFAZ e a NFC-e sai em contingência).</p>
<div class="grid">
  <form class="card" method="post" action="/_sim/sefaz/modo">
    <b>Como a SEFAZ responde</b>
    ${modes}
    <button class="pri" type="submit">Usar este modo</button>
  </form>
  <div class="card">
    <b>Outros testes</b>
    <form method="post" action="/_sim/sefaz/voltou" style="margin:10px 0">
      <button type="submit">A SEFAZ voltou (recebe as notas em contingência)</button>
      <div class="mut" style="font-size:13px">Agora: ${sefaz.held || sefaz.mode === 'contingencia' ? 'parada' : 'no ar'}</div>
    </form>
    <form method="post" action="/_sim/sefaz/cancelamento" style="margin:10px 0">
      <button type="submit">${sefaz.cancelRefuse ? 'Aceitar cancelamentos de novo' : 'Recusar cancelamentos (fora do prazo, 501)'}</button>
    </form>
    <form method="post" action="/_sim/sefaz/limpar" style="margin:10px 0">
      <button type="submit">Apagar as notas da SEFAZ simulada</button>
    </form>
  </div>
</div>
<h2>Notas na SEFAZ simulada</h2>
<div class="card" id="sefaz-notas"><span class="mut">Carregando…</span></div>`;
}

const SEFAZ_SCRIPT = `
async function loadSefaz(){
  const el=document.getElementById('sefaz-notas');if(!el)return;
  const r=await fetch('/_sim/sefaz/estado');if(!r.ok)return;const s=await r.json();
  const ev=n=>n.events.map(e=>e.tp==='110111'||e.tp==='110112'?'cancelada':e.tp==='110110'?'carta de correção '+esc(e.nSeq):esc(e.tp)).join(', ');
  el.innerHTML=s.notes.length?'<table><tr><th>Hora</th><th>Modelo</th><th>Nº</th><th>Total</th><th>cStat</th><th>Emissão</th><th>Eventos</th></tr>'+s.notes.map(n=>'<tr><td>'+hora(n.createdAt)+'</td><td>'+(n.modelo==='65'?'NFC-e':'NF-e')+'</td><td>'+esc(n.numero)+' / '+esc(n.serie)+'</td><td>R$ '+esc(String(n.vNF).replace('.',','))+'</td><td>'+esc(n.cStat)+'</td><td>'+(n.tpEmis==='9'?'<span class="tag offline">contingência</span>':'normal')+'</td><td class="mut">'+ev(n)+'</td></tr>').join('')+'</table>'+(s.voided.length?'<p class="mut">Inutilizados: '+s.voided.map(v=>esc(v.de)+' a '+esc(v.ate)+' (série '+esc(v.serie)+')').join(', ')+'</p>':''):'<span class="mut">Nenhuma nota do emissor próprio ainda.</span>';
}
loadSefaz();setInterval(loadSefaz,2000);`;

export function panelPage(sim, sefaz) {
  const modes = Object.entries(MODES)
    .map(
      ([k, v]) =>
        `<label class="opt"><input type="radio" name="mode" value="${k}" ${sim.mode === k ? 'checked' : ''}> <span>${esc(v)}</span></label>`,
    )
    .join('');
  const cents = Object.entries(CENTS_RULES)
    .map(([c, m]) => `<li>Total terminado em <b>,${c}</b>: ${esc(CENTS_TEXT[m] ?? m)}</li>`)
    .join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Focus NFe simulada</title><style>${CSS}</style></head><body><main>
<h1>Focus NFe simulada</h1>
<p class="mut">Responde como a Focus NFe, sem SEFAZ, sem CNPJ de verdade e sem certificado. Nenhuma nota daqui vale como nota fiscal.</p>
<div class="grid">
  <form class="card" method="post" action="/_sim/modo">
    <b>Como responder as próximas notas</b>
    ${modes}
    <button class="pri" type="submit">Usar este modo</button>
  </form>
  <div class="card">
    <b>Atalho pelo valor da venda</b>
    <p class="mut" style="margin:6px 0">Os centavos do total vencem o modo ao lado:</p>
    <ul style="margin:0;padding-left:18px">${cents}</ul>
    <p class="mut" style="margin:10px 0 0">Qualquer outro valor segue o modo escolhido.</p>
  </div>
  <div class="card">
    <b>Outros testes</b>
    <form method="post" action="/_sim/sefaz-voltou" style="margin:10px 0">
      <button type="submit">A SEFAZ voltou (contingência recebida)</button>
    </form>
    <form method="post" action="/_sim/cancelamento" style="margin:10px 0">
      <button type="submit">${sim.cancelRefuse ? 'Aceitar cancelamentos de novo' : 'Recusar cancelamentos (fora do prazo)'}</button>
      <div class="mut" style="font-size:13px">Agora: ${sim.cancelRefuse ? 'recusando' : 'aceitando'}</div>
    </form>
    <form method="post" action="/_sim/limpar" style="margin:10px 0">
      <button type="submit">Apagar as notas e recomeçar a numeração</button>
    </form>
  </div>
</div>
<h2>Notas emitidas</h2>
<div class="card" id="notas"><span class="mut">Carregando…</span></div>
<h2>O que o Comandou pediu</h2>
<div class="card" id="log"><span class="mut">Carregando…</span></div>
${sefazPanel(sefaz)}
<script>
const STATUS=${JSON.stringify(STATUS)};
const esc=s=>String(s??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
const brl=c=>(c/100).toFixed(2).replace('.',',');
const hora=s=>s?new Date(s).toLocaleTimeString('pt-BR'):'';
async function load(){
  const r=await fetch('/_sim/estado');if(!r.ok)return;const s=await r.json();
  document.getElementById('notas').innerHTML=s.notes.length?'<table><tr><th>Hora</th><th>Tipo</th><th>Nº</th><th>Total</th><th>Situação</th><th>SEFAZ</th><th></th></tr>'+s.notes.map(n=>{
    const off=n.offline?(n.settledAt?' <span class="tag">contingência recebida</span>':' <span class="tag offline">contingência pendente</span>'):'';
    const links=n.status==='autorizado'||n.status==='cancelado'?'<a href="/danfe/'+encodeURIComponent(n.ref)+'.html" target="_blank">DANFE</a> · <a href="/_sim/xml/'+encodeURIComponent(n.ref)+'" target="_blank">XML</a>':'';
    return '<tr><td>'+hora(n.createdAt)+'</td><td>'+(n.kind==='nfce'?'NFC-e':'NF-e')+'</td><td>'+esc(n.numero)+'</td><td>R$ '+brl(n.total)+'</td><td><span class="tag '+esc(n.status)+'">'+esc(STATUS[n.status]||n.status)+'</span>'+off+'</td><td class="mut">'+esc(n.mensagem_sefaz||'')+(n.cancelReason?'<br>Motivo: '+esc(n.cancelReason):'')+'</td><td>'+links+'</td></tr>'}).join('')+'</table>':'<span class="mut">Nenhuma nota ainda. Faça uma venda no Comandou e pague no caixa.</span>';
  document.getElementById('log').innerHTML=s.log.length?'<table><tr><th>Hora</th><th>Pedido</th><th>Resposta</th></tr>'+s.log.map(l=>'<tr><td>'+hora(l.at)+'</td><td><code>'+esc(l.method)+' '+esc(l.path)+'</code></td><td>'+esc(l.status)+' '+esc(l.result)+'</td></tr>').join('')+'</table>':'<span class="mut">O Comandou ainda não falou com a simulação.</span>';
}
load();setInterval(load,2000);
${sefaz ? SEFAZ_SCRIPT : ''}
</script>
</main></body></html>`;
}

export function danfePage(note) {
  const p = note.payload ?? {};
  const items = (p.items ?? [])
    .map(
      (i) =>
        `<tr><td>${esc(i.descricao)}</td><td>${esc(i.quantidade_comercial)} ${esc(i.unidade_comercial ?? 'UN')}</td><td style="text-align:right">${esc(String(i.valor_bruto ?? '').replace('.', ','))}</td></tr>`,
    )
    .join('');
  const key = note.chave.replace(/(\d{4})(?=\d)/g, '$1 ');
  const pend = note.offline && !note.settledAt;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFE ${note.kind === 'nfce' ? 'NFC-e' : 'NF-e'} ${esc(note.numero)} (simulado)</title>
<style>${CSS} .paper{max-width:380px;margin:24px auto;background:#fff;border:1px dashed #a8a29e;padding:18px;font:13px ui-monospace,monospace}
.c{text-align:center}.big{font-weight:700}.sim{background:#fee2e2;color:#991b1b;text-align:center;font-weight:700;padding:6px;margin:8px 0}</style></head><body>
<div class="paper">
<div class="sim">SIMULAÇÃO · SEM VALOR FISCAL</div>
<div class="c big">DANFE ${note.kind === 'nfce' ? 'NFC-e' : 'NF-e'}</div>
<div class="c">CNPJ ${esc(note.cnpj)}</div>
<div class="c">EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO</div>
${note.offline ? `<div class="c big">EMITIDA EM CONTINGÊNCIA${pend ? '<br>Pendente de autorização' : ''}</div>` : ''}
${note.status === 'cancelado' ? '<div class="sim">NOTA CANCELADA</div>' : ''}
<hr><table>${items}</table><hr>
<div>Valor a pagar R$ <b>${brl(note.total)}</b></div><hr>
<div class="c">Chave de acesso</div><div class="c">${key}</div>
<div class="c">Nº ${esc(note.numero)} Série ${esc(note.serie)}</div>
${note.protocolo ? `<div class="c">Protocolo ${esc(note.protocolo)}</div>` : ''}
</div></body></html>`;
}

export function consultPage(note, key) {
  const body = note
    ? `<p>Chave <code>${esc(note.chave)}</code></p>
<p>Situação: <span class="tag ${esc(note.status)}">${esc(STATUS[note.status] ?? note.status)}</span>${note.offline && !note.settledAt ? ' <span class="tag offline">contingência pendente</span>' : ''}</p>
<p>Valor: R$ ${brl(note.total)} · Nº ${esc(note.numero)} Série ${esc(note.serie)}</p>
<p><a href="/danfe/${encodeURIComponent(note.ref)}.html">Ver o DANFE</a></p>`
    : `<p>Nenhuma nota simulada com a chave <code>${esc(key)}</code>.</p>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Consulta da NFC-e (simulada)</title><style>${CSS}</style></head><body><main>
<h1>Consulta da NFC-e</h1><div class="warn">Esta é a consulta da Focus simulada. Na nota de verdade, o QR Code abre o site da SEFAZ do estado.</div>
<div class="card">${body}</div></main></body></html>`;
}

/** Consulta pública da NFC-e do emissor próprio (QR Code com a SEFAZ simulada). */
export function sefazConsultPage(note, key) {
  const body = note
    ? `<p>Chave <code>${esc(note.chave)}</code></p>
<p>Situação: <span class="tag ${note.cancelled ? 'cancelado' : 'autorizado'}">${note.cancelled ? 'Cancelada' : esc(note.xMotivo)}</span>${note.tpEmis === '9' ? ' <span class="tag offline">emitida em contingência</span>' : ''}</p>
<p>Valor: R$ ${esc(String(note.vNF).replace('.', ','))} · Nº ${esc(note.numero)} Série ${esc(note.serie)}</p>
<p>Protocolo ${esc(note.nProt)}</p>`
    : `<p>Nenhuma nota na SEFAZ simulada com a chave <code>${esc(key)}</code>.</p>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Consulta da NFC-e (SEFAZ simulada)</title><style>${CSS}</style></head><body><main>
<h1>Consulta da NFC-e</h1><div class="warn">Esta é a consulta da SEFAZ simulada. Na nota de verdade, o QR Code abre o site da SEFAZ do estado.</div>
<div class="card">${body}</div></main></body></html>`;
}
