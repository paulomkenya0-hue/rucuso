'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const roots=['admin','leader','staff','change-password','study','sports','heslb','heslb-pending-disbursement','loan-challenges','loan-pending','loan-review','tuition-signing','education','community','privacy','terms'];
const asset='<link rel="stylesheet" href="/css/rucuso-v2-phase4.css?v=20270102-4">';
function patchHtml(html,kind){
  assert(/<\/head>/i.test(html)&&/<body\b[^>]*>/i.test(html),'Invalid HTML structure');
  let out=html;
  if(!out.includes('/css/rucuso-v2-phase4.css'))out=out.replace(/<\/head>/i,asset+'\n</head>');
  if(!/<meta\b[^>]*\bname\s*=\s*["']referrer["']/i.test(out))out=out.replace(/<\/head>/i,'<meta name="referrer" content="'+(kind==='admin'?'no-referrer':'strict-origin-when-cross-origin')+'">\n</head>');
  out=out.replace(/<body\b[^>]*>/i,tag=>{
    const classes=['ru-phase4','ru-phase4-'+kind];
    if(/\sclass\s*=\s*(['"])/i.test(tag))return tag.replace(/\sclass\s*=\s*(['"])(.*?)\1/i,(_,q,c)=>` class=${q}${[...new Set([...c.split(/\s+/).filter(Boolean),...classes])].join(' ')}${q}`);
    return tag.replace(/>$/,` class="${classes.join(' ')}">`);
  });
  // Theme-color only; no CSP or application script changes.
  if(kind==='home')out=out.replace(/(<meta\s+name=["']theme-color["']\s+content=)["'][^"']*["']/i,'$1"#073d34"');
  return out;
}
function apply(root){
  for(const rel of ['index.html','css/portal.css','css/rucuso-v2.css','css/rucuso-v2-phase2.css','css/rucuso-v2-phase3.css','css/rucuso-v2-phase4.css','rucuso.webmanifest'])assert(fs.existsSync(path.join(root,rel)),`Missing ${rel}; install phases 1-3 first.`);
  const targets=[['index.html','home']];
  function walk(rel,kind){const dir=path.join(root,rel);if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(e.isSymbolicLink())continue;const p=path.posix.join(rel,e.name);if(e.isDirectory())walk(p,kind);else if(e.isFile()&&e.name==='index.html')targets.push([p,kind]);}}
  for(const rel of roots)walk(rel,/^(admin|leader|staff|change-password)$/.test(rel)?'admin':'service');
  const changes=[];let eligible=0;
  for(const [rel,kind] of targets){const file=path.join(root,rel);const old=fs.readFileSync(file,'utf8');if(!/css\/(portal|admin-modern)\.css/.test(old))continue;eligible++;const next=patchHtml(old,kind);if(old!==next)changes.push([file,next,rel]);}
  const manifest=path.join(root,'rucuso.webmanifest'),old=fs.readFileSync(manifest,'utf8'),data=JSON.parse(old);if(data.theme_color!=='#073d34'||data.background_color!=='#f3f6f2'){data.theme_color='#073d34';data.background_color='#f3f6f2';changes.push([manifest,JSON.stringify(data,null,2)+'\n','rucuso.webmanifest']);}
  for(const [file,content,rel] of changes){fs.writeFileSync(file,content,'utf8');console.log('Updated',rel);}
  console.log(`${eligible} eligible pages; ${changes.length} files changed. No database or backend edits.`);return {eligible,changed:changes.length};
}
if(require.main===module)apply(process.cwd());
module.exports={patchHtml,apply};
