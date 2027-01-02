'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const targets=['index.html','admin/dashboard/index.html','admin/announcements/index.html','admin/sms/index.html'];
function patch(html,home=false){
  assert(/<\/head>/i.test(html),'Missing head');
  const tags=[];
  if(!html.includes('/css/rucuso-v2-phase3.css'))tags.push('<link rel="stylesheet" href="/css/rucuso-v2-phase3.css?v=20270102-3">');
  if(!html.includes('/js/rucuso-v2-phase3.js'))tags.push('<script defer src="/js/rucuso-v2-phase3.js?v=20270102-3"></script>');
  if(home){
    if(!/rel=["']manifest["']/i.test(html))tags.push('<link rel="manifest" href="/rucuso.webmanifest">');
    else assert(html.includes('/rucuso.webmanifest'),'Existing manifest detected; review manually.');
    if(!/name=["']theme-color["']/i.test(html))tags.push('<meta name="theme-color" content="#142b4b">');
  }
  return tags.length?html.replace(/<\/head>/i,tags.join('\n')+'\n</head>'):html;
}
function apply(root){
  for(const f of [...targets,'js/rucuso-v2.js','js/rucuso-v2-phase2.js','js/rucuso-v2-phase3.js','css/rucuso-v2-phase3.css','rucuso.webmanifest','rucuso-pwa-sw.js','rucuso-offline.html','assets/rucuso-pwa/icon-192.png','assets/rucuso-pwa/icon-512.png'])assert(fs.existsSync(path.join(root,f)),`Missing ${f}. Run after Phase 1 and 2 from repo root.`);
  const changes=targets.map(f=>{const p=path.join(root,f),old=fs.readFileSync(p,'utf8');return [p,old,patch(old,f==='index.html')];}).filter(([,a,b])=>a!==b);
  for(const [p,,updated] of changes){fs.writeFileSync(p,updated);console.log('Updated',path.relative(root,p));}console.log(`${changes.length} pages changed. No backend changes.`);return changes.length;
}
if(require.main===module)apply(process.cwd());module.exports={patch,apply};
