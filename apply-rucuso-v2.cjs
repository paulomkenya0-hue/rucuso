// Run from repository root. Non-destructive, idempotent HTML insertion.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = process.cwd();
assert(fs.existsSync(path.join(root,'index.html')) && fs.existsSync(path.join(root,'css/portal.css')) && fs.existsSync(path.join(root,'js/app.js')), 'Run inside RUCUSO repository root.');
const publicPages = ['heslb','heslb-pending-disbursement','tuition-signing','loan-challenges','loan-pending','loan-review','education','community','study','sports'];
const targets = [['index.html','home'], ...publicPages.map(p=>[`${p}/index.html`,'service'])];
for (const dir of ['admin','leader','staff']) {
  const visit = rel => { if (!fs.existsSync(path.join(root,rel))) return; for(const ent of fs.readdirSync(path.join(root,rel),{withFileTypes:true})) {
    if(ent.isDirectory()) visit(`${rel}/${ent.name}`);
    else if(ent.name==='index.html' && !/\/(login|change-password)\//.test(`${rel}/`+ent.name)) targets.push([`${rel}/${ent.name}`,'admin']);
  }}; visit(dir);
}
const css = '<link rel="stylesheet" href="/css/rucuso-v2.css?v=20270102-1">';
const js = '<script defer src="/js/rucuso-v2.js?v=20270102-1"></script>';
const changes = [];
for(const [rel,kind] of targets) {
  const file=path.join(root,rel); if(!fs.existsSync(file)) continue;
  const before=fs.readFileSync(file,'utf8'); let after=before;
  // Limit overrides to pages using the shared stylesheet. Leave legacy bespoke pages untouched.
  if(!/css\/portal\.css/.test(before)) continue;
  assert(/<body\b[^>]*>/i.test(before) && /<\/head>/i.test(before),`Unexpected HTML: ${rel}`);
  if(!after.includes('/css/rucuso-v2.css')) after=after.replace(/<\/head>/i,`${css}\n${js}\n</head>`);
  after=after.replace(/<body\b[^>]*>/i, tag=>{
    if(/\bru-v2\b/.test(tag)) return tag;
    if(/\bclass\s*=\s*(["'])/i.test(tag)) return tag.replace(/\bclass\s*=\s*(["'])(.*?)\1/i,(_,q,c)=>`class=${q}${c} ru-v2 ru-v2-${kind}${q}`);
    return tag.replace(/>$/,` class="ru-v2 ru-v2-${kind}">`);
  });
  if(after!==before) changes.push([file,after,rel]);
}
for(const [file,after,rel] of changes){fs.writeFileSync(file,after);console.log('Updated',rel);}
console.log(`${changes.length} HTML pages changed. No backend or database edits.`);
