'use strict';
// Add only Phase 2 asset tags; never overwrite existing application HTML.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const services = ['heslb','tuition-signing','heslb-pending-disbursement','loan-challenges','loan-pending','loan-review','education','community','study','sports'];
function patchHtml(html, kind) {
  assert(/<\/head>/i.test(html), 'Missing closing head');
  assert(/<body\b[^>]*>/i.test(html), 'Missing body');
  let result = html;
  const tags = [];
  if (!result.includes('/css/rucuso-v2-phase2.css')) tags.push('<link rel="stylesheet" href="/css/rucuso-v2-phase2.css?v=20270102-2">');
  if (!result.includes('/js/rucuso-v2-phase2.js')) tags.push('<script defer src="/js/rucuso-v2-phase2.js?v=20270102-2"></script>');
  if(tags.length) result = result.replace(/<\/head>/i, tags.join('\n')+'\n</head>');
  result = result.replace(/<body\b[^>]*>/i, tag => {
    const classes = ['ru-phase2',`ru-phase2-${kind}`];
    if (/\sclass\s*=\s*(['"])/i.test(tag)) return tag.replace(/\sclass\s*=\s*(['"])(.*?)\1/i, (_,q,c)=>` class=${q}${[...new Set([...c.split(/\s+/).filter(Boolean),...classes])].join(' ')}${q}`);
    return tag.replace(/>$/,` class="${classes.join(' ')}">`);
  });
  return result;
}
function apply(root) {
  for (const f of ['index.html','css/portal.css','css/rucuso-v2.css','js/rucuso-v2.js','css/rucuso-v2-phase2.css','js/rucuso-v2-phase2.js']) assert(fs.existsSync(path.join(root,f)),`Missing ${f}. Run from repository root after installing Phase 1.`);
  const targets = services.map(s=>[`${s}/index.html`,'service']);
  for (const dir of ['admin','leader','staff']) {
    const walk = rel => {
      if(!fs.existsSync(path.join(root,rel))) return;
      for(const entry of fs.readdirSync(path.join(root,rel),{withFileTypes:true})) {
        if(entry.isDirectory() && !['login','change-password'].includes(entry.name)) walk(`${rel}/${entry.name}`);
        else if(entry.isFile() && entry.name==='index.html') targets.push([`${rel}/index.html`,'admin']);
      }
    }; walk(dir);
  }
  const changes=[]; let count=0;
  for(const [rel,kind] of targets) {
    const file=path.join(root,rel); if(!fs.existsSync(file)) continue;
    const old=fs.readFileSync(file,'utf8');
    if(!/css\/(portal|admin-modern)\.css/.test(old)) continue;
    const updated=patchHtml(old,kind); count++;
    if(updated!==old) changes.push([file,updated,rel]);
  }
  for(const [file,updated,rel] of changes) {fs.writeFileSync(file,updated,'utf8'); console.log('Updated',rel);}
  console.log(`${changes.length} changed; ${count} eligible pages. Backend unchanged.`);
  return changes.length;
}
if(require.main===module) apply(process.cwd());
module.exports={patchHtml,apply};
