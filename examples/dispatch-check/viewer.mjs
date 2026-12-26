// SPDX-License-Identifier: Apache-2.0
import { assess } from './audit.mjs';

export function viewer(trace, rules, evidence) {
  const examples = [
    ['Observed', 'These six shapes were each run twice, once per setting.', () => {}],
    ['Erase calls', 'Simulated. Keep both outputs, but discard the call record.', row => { row.on.calls = []; }],
    ['Change scores', 'Simulated. Leave the winning IDs intact but substitute a different score digest.',
      row => { row.on.scores = 'b'.repeat(64); }],
    ['Move the gate', 'Simulated. A reviewer uses a nine-row cutoff to interpret the original calls.', () => {}],
  ];
  const data = examples.map(([label, note, change], i) => {
    const sample = structuredClone(trace);
    sample.cases.forEach(change);
    const contract = structuredClone(rules);
    if (i === 3) contract.route.rows[1] = 9;
    const results = assess(sample, contract).cases;
    return {label, note, results, shapes:sample.cases.map(c => [c.rows, c.keys, c.blocks, c.on.calls[0] ?? 'missing'])};
  });
  const links = Object.fromEntries(Object.entries(evidence.queries).map(([key, record]) =>
    [key, {id:record.proof.receiptId, query:record.bundle.receipt.query,
           object:record.bundle.receipt.returned[0].objectId}]));
  const payload = JSON.stringify({data,links,pin:evidence.pin}).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Which kernel ran? · Dispatch check</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5f0;color:#192b31;font:16px/1.55 system-ui,sans-serif}
main{margin:auto;max-width:1080px;padding:40px 32px}header{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #b7c3bd;padding-bottom:14px}
header,b,label,.tag,code{font:600 12px/1.45 ui-monospace,monospace;letter-spacing:.055em}
header,label{color:#276055}h1{font:500 clamp(35px,5.3vw,62px)/1.05 Georgia,serif;letter-spacing:-.035em;margin:.65em 0 .3em}
p{margin:.45em 0}#intro{max-width:68ch;margin-bottom:24px;color:#42565b}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 12px}
button{font:600 14px system-ui;background:#fff;color:#203438;border:1px solid #b6c2be;border-radius:5px;padding:10px 14px;cursor:pointer}
button[aria-pressed=true]{background:#163e39;color:white;border-color:#163e39}button:hover{border-color:#146b5b}button:focus-visible{outline:3px solid #ef9a49;outline-offset:3px}
#note{color:#465c60;font-size:14px}section{display:grid;grid-template-columns:1.65fr 1fr;gap:24px;margin:24px 0}
table{width:100%;border-collapse:collapse;font-size:14px;border-block:1.5px solid #556963;font-variant-numeric:tabular-nums}
th,td{padding:11px 7px;text-align:right}th{border-bottom:1px solid #a2b2af;font-weight:600;font-size:13px;color:#42565b}
td:nth-child(n+4),th:nth-child(n+4){text-align:left}td:last-child{width:30%}tr[data-active] td{background:#e2eee8}
td button{background:none;border:0;border-radius:0;padding:0;display:block;text-decoration:underline;text-underline-offset:3px;color:#175e50;font-weight:650}
td button[data-status=fallback]{color:#83510e}td button[data-status=unexpected],td button[data-status=mismatch]{color:#a03825}
aside{background:#163e39;color:#fff;padding:22px 24px;border-radius:8px;min-width:0}
aside b{color:#abe4c9}aside h2{font:500 27px/1.1 Georgia,serif;margin:15px 0}aside p{font-size:14px}aside hr{border:0;border-top:1px solid #58827b;margin:18px 0}
aside code,details code{display:block;margin-top:7px;overflow-wrap:anywhere;font-weight:400;letter-spacing:0}
aside code{color:#c4e8d8}summary{cursor:pointer}footer{font-size:14px;color:#435b60;max-width:86ch}details{margin-top:18px}
@media(max-width:820px){main{padding:22px 15px}section{grid-template-columns:1fr;gap:16px}th,td{padding:10px 4px;font-size:12px}td button{font-size:12px}header{font-size:10px}h1{margin-top:24px}}
</style>
<main>
<header><span>KNOLO / DISPATCH CHECK</span><span>APPLE M4 · SIX PROBES</span></header>
<h1>Which kernel ran?</h1>
<p id="intro">All six output pairs matched. Only three exercised the optimized scorer. Inspect a row or change what the reviewer knows.</p>
<nav aria-label="Evidence scenarios"></nav>
<p id="note" aria-live="polite"></p>
<section>
<table><caption style="text-align:left;margin-bottom:12px">Flag enabled · observed calls</caption>
<thead><tr><th>Rows</th><th>Keys</th><th>Blocks</th><th>Kernel</th><th>Verdict</th></tr></thead><tbody></tbody></table>
<aside aria-live="polite"></aside>
</section>
<footer>Only the first view uses the original evidence. The other views change a copy. A receipt identifies the rule the reviewer retrieved. It cannot authenticate hardware or measure end-to-end speed.
<details><summary>Image pin and review receipts</summary><div id="pins"></div></details></footer>
</main>
<script>
const {data,links,pin}=${payload};
const el=(parent,tag,text)=>{const item=document.createElement(tag);item.textContent=text;parent.append(item);return item};
const box=document.querySelector('aside'),body=document.querySelector('tbody'),bar=document.querySelector('nav');
const words={exercised:'Fast path verified in the trace',fallback:'Expected fallback',unknown:'Missing evidence',unexpected:'Dispatch differs from policy',mismatch:'Output mismatch',uncontrolled:'No clean control'};
function select(i,j){
 const r=data[i].results[j],s=data[i].shapes[j],article=links[r.card];
 [...body.rows].forEach((row,x)=>row.toggleAttribute('data-active',x===j));
 box.replaceChildren();el(box,'b',i?'SIMULATION':'RECORDED PAIR');
 el(box,'h2',words[r.status]);el(box,'p',s[0]+' rows · '+s[1].toLocaleString('en-US')+' keys · '+s[2]+' blocks');
 el(box,'p',r.reason+'.');el(box,'hr','');el(box,'b','RETRIEVED GUIDANCE');el(box,'p',article.query);
 el(box,'code',article.id);
}
function show(i){
 [...bar.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
 document.querySelector('#note').textContent=data[i].note;
 document.querySelector('caption').textContent=i?'Flag enabled · simulated review':'Flag enabled · observed calls';
 body.replaceChildren();
 data[i].shapes.forEach((values,j)=>{
  const tr=el(body,'tr','');
  values.forEach(x=>el(tr,'td',x.toLocaleString('en-US')));
  const st=data[i].results[j].status,b=el(el(tr,'td',''),'button',st);
  b.dataset.status=st;b.onclick=()=>select(i,j);b.setAttribute('aria-label','Case '+(j+1)+' '+st);
 });
 select(i,i===3?2:1);
}
data.forEach((d,i)=>{el(bar,'button',d.label).onclick=()=>show(i)});
const pins=document.getElementById('pins');
el(pins,'code','SHA-256 '+pin.sha256);el(pins,'code','State root '+pin.stateRoot);
Object.values(links).forEach(r=>el(pins,'code',r.query+' · '+r.id+' · '+r.object));show(0);
</script></html>`;
}
