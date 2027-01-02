'use strict';
// Local, read-only deployment checks. Never reads or prints secret contents.
const fs=require('node:fs');const path=require('node:path');const {spawnSync}=require('node:child_process');
const root=process.cwd();
const tracked=spawnSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'});
const files=tracked.status===0?tracked.stdout.split('\0').filter(Boolean):[];
const backups=files.filter(f=>/(^|\/)(RUCUSO-BACKUPS|backups?|\.git)(\/|$)/i.test(f));
const sensitive=files.filter(f=>/(^|\/)(\.env(?:\..+)?|[^/]+\.(?:pem|key|p12|pfx|jks|keystore))$/i.test(f)&&!/(\.example|\.sample|\.template)$/i.test(f));
console.log('Phase 4 local audit (not a production security certification)');
console.log('Git tracked-file audit:',tracked.status===0?'available':'unavailable');
console.log('Tracked backup files:',backups.length,'; tracked potentially sensitive filenames:',sensitive.length);
if(fs.existsSync(path.join(root,'RUCUSO-BACKUPS')))console.log('REVIEW: RUCUSO-BACKUPS exists locally; verify that hosting excludes it.');
let missing=0,csp=0,total=0;
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(e.isSymbolicLink()||['.git','RUCUSO-BACKUPS','node_modules','android-app','supabase','tests'].includes(e.name))continue;const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(e.name==='index.html'){const html=fs.readFileSync(p,'utf8');if(!/css\/(portal|admin-modern)\.css/.test(html))continue;total++;if(!html.includes('/css/rucuso-v2-phase4.css'))missing++;if(!/Content-Security-Policy/i.test(html))csp++;}}}
walk(root);console.log(`Eligible pages: ${total}; missing Phase 4: ${missing}; no CSP meta: ${csp}`);
console.log('CSP meta presence does not establish effectiveness. Check response headers, RLS, MFA, backups, delivery reconciliation and restore tests before production sign-off.');
if(backups.length||sensitive.length||missing||tracked.status!==0)process.exitCode=1;
