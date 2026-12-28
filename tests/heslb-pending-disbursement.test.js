// RUCUSO — temporary HESLB pending-disbursement intake (migration 041).
//
// Covers the spec for /heslb-pending-disbursement/ and
// /admin/heslb-pending-disbursement/: valid submissions, invalid registration
// numbers, invalid Form Four Index Numbers, automatic upper-casing, missing
// mandatory fields, duplicate registration numbers, duplicate index numbers,
// public users cannot read submissions, unauthorized administrators cannot
// access records, authorized administrators can view and export records, and
// closed forms reject new submissions.
//
// Server behaviour is asserted two ways: statically against the shipped
// migration text (RLS, grants, gates, constraints), and — where a browser
// behaviour matters — by running the real JS in a vm against a stub Supabase.
// The optional isolated PostgreSQL test is tests/heslb-pending-postgres.
// integration.js (needs RUCUSO_PGLITE_PATH); nothing here touches a live DB.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),cp=require('node:child_process'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const ROOT=path.join(__dirname,'..');
class Node{constructor(){this.textContent='';this.value='';this.checked=false;this.hidden=true;this.disabled=false;this.children=[];this.events={};this.elements={};}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}addEventListener(k,f){this.events[k]=f;}setAttribute(){}reset(){this.wasReset=true;}focus(){this.focused=true;}click(){}}
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};

// ---------------------------------------------------------------------------
// 1. normalize / validate / error — upper-casing, formats, mandatory fields
// ---------------------------------------------------------------------------
(function(){
 const w={};vm.runInNewContext(read('js/heslb-pending-common.js'),{window:w});
 const{normalize,validate,error}=w.RucusoHeslbPending;
 const base={full_name:'Paulo Mahende Gaitirya',registration_number:'RU/BAFIT/2025/0001',form_four_index:'S1234.0001.2000',gender:'MALE',first_disbursement_pending:true,transfer_pending:true};

 // Valid submissions: every legitimate RU programme code, both index prefixes.
 for(const reg of['RU/BAFIT/2025/0001','RU/FASS/2024/0123','RU/LAW/2023/9999','RU/ICT-ENG/2024/0001','RU/LLB-EDU/2025/007','RU/DED/2026/1']){
  assert.equal(validate(normalize({...base,registration_number:reg})),'','expected valid reg: '+reg);
 }
 for(const idx of['S1234.0001.2000','P5230.0178.2021','S0001.9999.2024']){
  assert.equal(validate(normalize({...base,form_four_index:idx})),'','expected valid index: '+idx);
 }
 for(const gender of['MALE','FEMALE','M','F']){
  assert.equal(validate(normalize({...base,gender})),'','expected valid gender: '+gender);
 }

 // Invalid registration numbers (validated separately from the index number).
 for(const reg of['BAFIT/2025/0001','RU/BAFIT/2025','RU//2025/0001','RU/BAFIT/25/0001','RU/BAFIT/2025/','XX/BAFIT/2025/0001','RU/BA#FIT/2025/0001','RU/BAFIT/2025/0001X']){
  assert.equal(validate(normalize({...base,registration_number:reg})),'INVALID_REG','expected INVALID_REG for: '+reg);
 }
 // Pasted separators are stripped first, exactly as the migration does it.
 assert.equal(normalize({...base,registration_number:' ru / bafit / 2025 / 0001 '}).registration_number,'RU/BAFIT/2025/0001');
 // Invalid Form Four index numbers (validated separately from the reg number).
 for(const idx of['S/P1234.0001.2000','1234.0001.2000','S1234.00001.2000','X1234.0001.2000','S1234.0001','']){
  assert.equal(validate(normalize({...base,form_four_index:idx})),'INVALID_INDEX','expected INVALID_INDEX for: '+idx);
 }

 // Automatic upper-casing of everything before saving.
 const norm=normalize({full_name:'  paulo   mahende gaitirya ',registration_number:' ru / bafit /2025/0001 ',form_four_index:' s1234.0001.2000 ',gender:'female',first_disbursement_pending:true,transfer_pending:true});
 assert.equal(norm.full_name,'PAULO MAHENDE GAITIRYA');
 assert.equal(norm.registration_number,'RU/BAFIT/2025/0001');
 assert.equal(norm.form_four_index,'S1234.0001.2000');
 assert.equal(norm.gender,'FEMALE');
 assert.equal(validate(norm),'','upper-cased payload must still validate');

 // Missing mandatory fields.
 assert.equal(validate(normalize({...base,full_name:''})),'INVALID_NAME');
 assert.equal(validate(normalize({...base,full_name:'Two Names'})),'INVALID_NAME');
 assert.equal(validate(normalize({...base,registration_number:''})),'INVALID_REG');
 assert.equal(validate(normalize({...base,form_four_index:''})),'INVALID_INDEX');
 assert.equal(validate(normalize({...base,gender:''})),'INVALID_GENDER');
 assert.equal(validate(normalize({...base,first_disbursement_pending:false})),'CONFIRMATION_REQUIRED');
 assert.equal(validate(normalize({...base,transfer_pending:false})),'CONFIRMATION_REQUIRED');
 assert.equal(validate(normalize({...base,first_disbursement_pending:false,transfer_pending:false})),'CONFIRMATION_REQUIRED');

 // Copy: every failure returns one actionable sentence, and the closed form is
 // announced as closed rather than as a generic failure.
 for(const code of['INVALID_NAME','INVALID_REG','INVALID_INDEX','INVALID_GENDER','CONFIRMATION_REQUIRED','DUPLICATE_REG','DUPLICATE_INDEX','INTAKE_CLOSED','NOT_AUTHORIZED']){
  const msg=error(code);
  assert.ok(msg&&msg.length>10,'error copy missing for '+code);
  assert.equal(error(new Error(code)),msg,'Error(code) must map to the same copy');
 }
 assert.match(error({message:'relation "public.heslb_pending_disbursement_submissions" does not exist'}),/MIGRATION 041/);
})();

// ---------------------------------------------------------------------------
// 2. Public form flow (real js/heslb-pending.js against a stub RPC)
// ---------------------------------------------------------------------------
async function setupPublic({open=true,submit=null}={}){
 const nodes={},calls=[],$=id=>nodes[id]||=new Node();
 const form=$('hpd-form');
 const values={full_name:'Paulo Mahende Gaitirya',registration_number:'ru/bafit/2025/0001',form_four_index:'s1234.0001.2000',gender:'male',first_disbursement_pending:true,transfer_pending:true};
 for(const[k,v]of Object.entries(values)){const n=new Node();if(typeof v==='string')n.value=v;else n.checked=v;form.elements[k]=n;}
 const client={rpc:async(name,args)=>{calls.push({name,args});
  if(name==='heslb_pending_disbursement_info')return{data:{is_open:open}};
  if(name==='submit_heslb_pending_disbursement'){if(submit)return submit(args);return{data:{reference:'HPD-TEST'}};}
  return{data:null};}};
 const window={RucusoAPI:{client}};
 const context={window,crypto:require('node:crypto').webcrypto,document:{getElementById:$,createElement:()=>new Node()},console,Blob,URL:{createObjectURL:()=>'',revokeObjectURL(){}},setTimeout:f=>f(),navigator:{clipboard:{writeText:async()=>{}}}};
 for(const file of['js/community-common.js','js/heslb-pending-common.js','js/heslb-pending.js'])vm.runInNewContext(read(file),context);
 await flush();
 return{$,calls,form,values};
}

// ---------------------------------------------------------------------------
// 3. Admin dashboard flow (real js/heslb-pending-admin.js)
// ---------------------------------------------------------------------------
async function setupAdmin({allowed=true,role='super_admin',duplicates=[]}={}){
 const nodes={},calls=[],audit=[],$=id=>nodes[id]||=new Node();
 const rows=Array.from({length:606},(_,i)=>({id:'id-'+i,reference:'HPD-'+String(i).padStart(4,'0'),full_name:'Synthetic Student '+i,registration_number:'RU/BAFIT/2025/'+String(i).padStart(4,'0'),form_four_index:'S1234.'+String(i).padStart(4,'0')+'.2024',gender:i%2?'FEMALE':'MALE',created_at:'2026-12-15T00:00:00Z'}));
 let exported;
 const client={rpc:async(name,args)=>{calls.push({name,args});
  if(name==='can_manage_heslb_pending_disbursement')return{data:allowed};
  if(name==='list_heslb_pending_disbursement'){const filtered=args.p_search?rows.filter(r=>r.full_name.includes(args.p_search)):rows;const start=args.p_before_id?filtered.findIndex(r=>r.id===args.p_before_id)+1:0;return{data:{rows:filtered.slice(start,start+200),total:filtered.length,snapshot:'2026-12-16T00:00:00Z'}};}
  if(name==='heslb_pending_disbursement_duplicates')return{data:duplicates};
  if(name==='heslb_pending_disbursement_info')return{data:{is_open:true}};
  return{data:null};}};
 const window={RucusoAPI:{client,logDataAccess:async(...args)=>{audit.push(args);return true;}},RucusoGuard:{requireRole:async()=>({profile:{role}})},RucusoHeslbPendingExcel:{workbook:s=>{exported=s;return new Uint8Array();}}};
 const context={window,crypto:require('node:crypto').webcrypto,document:{getElementById:$,createElement:()=>new Node()},console,Blob,URL:{createObjectURL:()=>'',revokeObjectURL(){}},setTimeout:f=>f(),navigator:{clipboard:{writeText:async()=>{}}}};
 for(const file of['js/community-common.js','js/heslb-pending-common.js','js/heslb-pending-admin.js'])vm.runInNewContext(read(file),context);
 await flush();
 return{$,calls,audit,exported:()=>exported};
}

(async()=>{
 // --- Valid submission: lower-case input arrives upper-cased, twice-saved flag ---
 const u=await setupPublic();
 assert.equal(u.$('hpd-form').hidden,false,'open form becomes visible');
 assert.match(u.$('hpd-status').textContent,/Hakiki/);
 await u.form.events.submit({preventDefault(){}});
 const saves=u.calls.filter(c=>c.name==='submit_heslb_pending_disbursement');
 assert.equal(saves.length,1);
 assert.equal(saves[0].args.p_payload.full_name,'PAULO MAHENDE GAITIRYA','names are upper-cased before saving');
 assert.equal(saves[0].args.p_payload.registration_number,'RU/BAFIT/2025/0001');
 assert.equal(saves[0].args.p_payload.form_four_index,'S1234.0001.2000');
 assert.equal(saves[0].args.p_payload.gender,'MALE');
 assert.equal(saves[0].args.p_payload.first_disbursement_pending,true);
 assert.equal(saves[0].args.p_payload.transfer_pending,true);
 assert.ok(saves[0].args.p_key,'an idempotency key is sent');
 assert.equal(u.form.hidden,true);
 assert.equal(u.$('hpd-success').hidden,false);
 assert.equal(u.$('hpd-reference').textContent,'HPD-TEST');
 assert(u.form.wasReset);
 // A third submit after success does nothing.
 await u.form.events.submit({preventDefault(){}});
 assert.equal(u.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').length,1);

 // --- Invalid registration number / index number: no RPC is spent ---
 const bad=await setupPublic();
 bad.form.elements.registration_number.value='BAFIT/2025/0001';
 await bad.form.events.submit({preventDefault(){}});
 assert.match(bad.$('hpd-status').textContent,/RU\//);
 assert.equal(bad.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').length,0);
 bad.form.elements.registration_number.value='RU/BAFIT/2025/0001';
 bad.form.elements.form_four_index.value='S/P1234.0001.2000';
 await bad.form.events.submit({preventDefault(){}});
 assert.match(bad.$('hpd-status').textContent,/INDEX NUMBER/);
 assert.equal(bad.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').length,0);
 assert.equal(bad.$('hpd-success').hidden,true);

 // --- Missing mandatory fields are refused client-side ---
 const missing=await setupPublic();
 missing.form.elements.full_name.value='';
 await missing.form.events.submit({preventDefault(){}});
 assert.match(missing.$('hpd-status').textContent,/MAJINA MATATU/);
 missing.form.elements.full_name.value='Paulo Mahende Gaitirya';
 missing.form.elements.first_disbursement_pending.checked=false;
 await missing.form.events.submit({preventDefault(){}});
 assert.match(missing.$('hpd-status').textContent,/HALI MBILI/);
 assert.equal(missing.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').length,0);

 // --- Duplicates: surfaced to the student, form stays open, nothing saved twice ---
 for(const[code,re]of[['DUPLICATE_REG',/REGISTRATION NUMBER HII IMESHATUMWA AWALI/],['DUPLICATE_INDEX',/FORM FOUR INDEX NUMBER HII IMESHATUMWA AWALI/]]){
  const dup=await setupPublic({submit:()=>({error:{message:code}})});
  await dup.form.events.submit({preventDefault(){}});
  assert.match(dup.$('hpd-status').textContent,re);
  assert.equal(dup.$('hpd-form').hidden,false,'a duplicate keeps the form open for correction');
  assert.equal(dup.$('hpd-closed').hidden,true);
  assert.equal(dup.$('hpd-success').hidden,true);
 }

 // --- Network failure then retry reuses the same idempotency key ---
 let attempt=0;
 const retry=await setupPublic({submit:()=>{if(++attempt===1)return{error:{message:'network error'}};return{data:{reference:'HPD-RETRY'}};}});
 await retry.form.events.submit({preventDefault(){}});
 assert.equal(retry.$('hpd-form').hidden,false);
 assert.equal(retry.$('hpd-status').className,'ts-error');
 await retry.form.events.submit({preventDefault(){}});
 const keys=retry.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').map(c=>c.args.p_key);
 assert.equal(keys.length,2);
 assert.equal(keys[0],keys[1],'the retry reuses the idempotency key');
 assert.equal(retry.$('hpd-reference').textContent,'HPD-RETRY');

 // --- Closed form: rejects new submissions and says so professionally ---
 const closed=await setupPublic({open:false});
 assert.equal(closed.$('hpd-form').hidden,true,'a closed form never renders');
 assert.equal(closed.$('hpd-closed').hidden,false);
 assert.match(closed.$('hpd-status').textContent,/UMEFUNGWA/);
 assert.equal(closed.calls.filter(c=>c.name==='submit_heslb_pending_disbursement').length,0);
 // Closing between load and submit is handled too.
 const lateClose=await setupPublic({submit:()=>({error:{message:'INTAKE_CLOSED'}})});
 await lateClose.form.events.submit({preventDefault(){}});
 assert.equal(lateClose.$('hpd-closed').hidden,false);
 assert.equal(lateClose.$('hpd-form').hidden,true);

 // --- Unauthorized administrator sees no inbox and no rows ---
 const denied=await setupAdmin({allowed:false});
 assert.equal(denied.$('hpd-inbox').hidden,true);
 assert(!denied.calls.some(c=>c.name==='list_heslb_pending_disbursement'));
 assert(!denied.calls.some(c=>c.name==='heslb_pending_disbursement_duplicates'));
 assert.match(denied.$('hpd-status').textContent,/HUNA RUHUSA/);

 // --- Authorized administrator: list, totals, search, duplicates, export ---
 const a=await setupAdmin();
 assert.equal(a.$('hpd-inbox').hidden,false);
 assert.equal(a.$('hpd-list').children.length,200,'first page of 200');
 assert.match(a.$('hpd-loaded').textContent,/kati ya 606/,'total submissions are shown');
 const first=a.$('hpd-list').children[0];
 assert.equal(first.children[0].textContent,'Synthetic Student 0','full names are shown');
 const detail=first.children[1].textContent;
 for(const part of['RU/BAFIT/2025/0000','S1234.0000.2024','MALE','Imepokelewa:'])assert.ok(detail.includes(part),'card shows '+part);
 // No payload or attestation internals are sent with a list request.
 const listCall=a.calls.find(c=>c.name==='list_heslb_pending_disbursement');
 assert.ok(listCall,'the list RPC was called');
 assert.equal(listCall.args.p_snapshot,null,'the first page uses no snapshot');
 assert(!Object.hasOwn(listCall.args,'p_payload'));
 // Search by name / registration number / index number (server-side filter).
 a.$('hpd-search').value='605';
 await a.$('hpd-search-form').events.submit({preventDefault(){}});await flush();
 assert.equal(a.$('hpd-list').children.length,1);
 assert.match(a.$('hpd-loaded').textContent,/kati ya 1/);
 a.$('hpd-search').value='';await a.$('hpd-search-form').events.submit({preventDefault(){}});await flush();
 // Duplicate warnings render when the server reports groups…
 const withDup=await setupAdmin({duplicates:[{field:'full_name',value:'PAULO MAHENDE GAITIRYA',n:2,refs:['HPD-0001','HPD-0002']}]});
 assert.equal(withDup.$('hpd-duplicates').hidden,false);
 assert.match(withDup.$('hpd-duplicates').children[0].textContent,/makundi 1/);
 assert.ok(withDup.$('hpd-duplicates').children[1].children.some(li=>li.textContent.includes('PAULO MAHENDE GAITIRYA')));
 // …and stay hidden when there are none.
 assert.equal(a.$('hpd-duplicates').hidden,true);

 // --- Export: every row, every page, audited, real XLSX built separately ---
 await a.$('hpd-excel').events.click();await flush();
 assert.equal(a.exported()[0].rows.length,606,'export fetches ALL rows, not one page');
 assert(a.calls.filter(c=>c.name==='list_heslb_pending_disbursement'&&c.args.p_before_id).length>=3,'cursor pagination was used');
 assert.deepEqual(a.audit.map(x=>[x[0],x[1],x[2]]),[
  ['export','heslb_pending_disbursement','requested'],
  ['export','heslb_pending_disbursement','prepared'],
  ['export','heslb_pending_disbursement','download_initiated']],'export stages are audited under this module\'s dataset');
 assert.equal(a.audit[1][3],606);

 // --- Open/close is super_admin only ---
 assert.equal(a.$('hpd-settings').hidden,false);
 assert.match(a.$('hpd-open-state').textContent,/iko wazi/);
 await a.$('hpd-toggle').events.click();await flush();
 assert(a.calls.some(c=>c.name==='configure_heslb_pending_disbursement'&&c.args.p_open===false),'super admin can close the form');
 const plain=await setupAdmin({role:'admin'});
 assert.equal(plain.$('hpd-settings').hidden,true,'non-super admin gets no intake switch');

 // --- Page wiring: ids exist, no innerHTML, guard is present ---
 for(const[file,html,guards]of[
  ['js/heslb-pending.js','heslb-pending-disbursement/index.html',false],
  ['js/heslb-pending-admin.js','admin/heslb-pending-disbursement/index.html',true]]){
  const src=read(file),page=read(html);
  new vm.Script(src);
  assert(!src.includes('innerHTML'),file+' never writes innerHTML');
  const ids=[...page.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size,'duplicate ids in '+html);
  for(const m of src.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(m[1]),'missing id in '+html+': '+m[1]);
  assert(page.includes('rel="icon"'),html+' declares a favicon');
  assert(page.includes('Content-Security-Policy'),html+' declares a CSP');
  assert.equal(page.includes('/js/auth-guard.js'),guards,html+' loads the auth guard only on the admin page');
  assert.equal(page.includes('/js/heslb-pending-admin.js'),guards,html+' must not load the admin bundle');
 }

 // --- The public bundle cannot read anybody's submission ---
 const publicJs=read('js/heslb-pending.js');
 assert(!publicJs.includes('list_heslb_pending_disbursement'),'the public page never calls the list RPC');
 assert(!publicJs.includes('heslb_pending_disbursement_duplicates'));
 assert(!publicJs.includes('configure_heslb_pending_disbursement'));

 // --- The page itself: four data fields, both eligibility statements, no extras ---
 const publicPage=read('heslb-pending-disbursement/index.html');
 for(const extra of['name="phone"','name="email"','name="bank','name="account','name="loan','name="programme','type="tel"'])assert(!publicPage.includes(extra),'no unnecessary field: '+extra);
 assert.match(publicPage,/halipokei tena usajili mpya/,'the closed notice is professional and specific');
 assert.match(publicPage,/Hujapokea malipo ya kwanza/,'eligibility condition 1 is stated');
 assert.match(publicPage,/haujahamishwa/,'eligibility condition 2 is stated');
 assert.match(publicPage,/Hakihakikishi malipo/,'the page never claims submission guarantees disbursement');
 assert.equal((publicPage.match(/type="checkbox"/g)||[]).length,2,'exactly the two required confirmations');
 assert.equal((publicPage.match(/<input name="(?!first_disbursement_pending|transfer_pending)/g)||[]).length,3,'three text inputs');
 assert.equal((publicPage.match(/<select name="gender"/g)||[]).length,1,'one gender select');

 // ---------------------------------------------------------------------------
 // 4. Migration 041: RLS, grants, gates, constraints, closure
 // ---------------------------------------------------------------------------
 const sql=read('supabase/migrations/041_heslb_pending_disbursement.sql');
 // Statement-level checks run on comment-stripped SQL so prose cannot match.
 const sqlCode=sql.replace(/--[^\n]*/g,' ');
 assert.match(sql,/begin;/);
 assert.match(sql,/commit;/);

 // RLS on, zero policies, all grants revoked: nobody reads the tables directly.
 assert.match(sql,/alter table public\.heslb_pending_disbursement_settings enable row level security/);
 assert.match(sql,/alter table public\.heslb_pending_disbursement_submissions enable row level security/);
 assert.match(sql,/revoke all on public\.heslb_pending_disbursement_settings,public\.heslb_pending_disbursement_submissions from public,anon,authenticated/);
 assert.doesNotMatch(sql,/create policy/i,'no permissive policy exists on these tables');

 // Input constraints, including DB-level upper case and duplicate detection.
 assert.match(sql,/submission_key uuid not null unique/);
 assert.match(sql,/reference text not null unique/);
 assert.match(sql,/registration_number text not null unique check\(registration_number~/);
 assert.match(sql,/form_four_index text not null unique check\(form_four_index~/);
 assert.match(sql,/full_name=upper\(full_name\)/,'the database stores upper case only');
 assert.match(sql,/gender in\('MALE','FEMALE'\)/);
 assert.match(sql,/check\(first_disbursement_pending\)/);
 assert.match(sql,/check\(transfer_pending\)/);
 assert.match(sql,/create index if not exists heslb_pending_disbursement_order/);

 // Submission RPC: normalise, validate, lock, idempotent, closed => reject.
 const submit=sql.match(/create or replace function public\.submit_heslb_pending_disbursement[\s\S]*?end;\$\$/);
 assert.ok(submit,'submit RPC exists');
 for(const token of[
  /upper\(regexp_replace\(btrim\(p_payload->>'full_name'\)/,
  /raise exception 'INVALID_NAME'/,/raise exception 'INVALID_REG'/,/raise exception 'INVALID_INDEX'/,
  /raise exception 'INVALID_GENDER'/,/raise exception 'CONFIRMATION_REQUIRED'/,
  /for update/,
  /where submission_key=p_key/,
  /raise exception 'DUPLICATE_REG'/,/raise exception 'DUPLICATE_INDEX'/])assert.match(submit[0],token,'submit enforces '+token);
 assert.ok(submit[0].indexOf("'INTAKE_CLOSED'")<submit[0].indexOf('insert into public.heslb_pending_disbursement_submissions'),'closure is checked before any insert');
 assert.ok(submit[0].indexOf('for update')<submit[0].indexOf("'INTAKE_CLOSED'"),'the settings row is locked across the check');

 // Grants: anon gets exactly info + submit.
 assert.match(sql,/grant execute on function public\.heslb_pending_disbursement_info\(\),public\.submit_heslb_pending_disbursement\(jsonb,uuid\)to anon,authenticated/);
 for(const fn of['can_manage_heslb_pending_disbursement','list_heslb_pending_disbursement','configure_heslb_pending_disbursement','heslb_pending_disbursement_duplicates']){
  assert.doesNotMatch(sql,new RegExp('(?:^|\\n)grant[^;\\n]*'+fn+'[^;\\n]*anon','m'),fn+' is never granted to anon');
 }

 // Read gate: the existing HESLB manager permission, re-checked server-side.
 assert.match(sql,/select public\.is_heslb_manager\(\);/,'the gate aliases the existing is_heslb_manager()');
 const list=sql.match(/create or replace function public\.list_heslb_pending_disbursement[\s\S]*?end;\$\$/);
 assert.ok(list,'list RPC exists');
 assert.match(list[0],/if not public\.can_manage_heslb_pending_disbursement\(\)then raise exception 'NOT_AUTHORIZED'using errcode='42501'/);
 const dups=sql.match(/create or replace function public\.heslb_pending_disbursement_duplicates\(\)[\s\S]*?end;\$\$/);
 assert.ok(dups,'duplicates RPC exists');
 assert.match(dups[0],/if not public\.can_manage_heslb_pending_disbursement\(\)then raise exception 'NOT_AUTHORIZED'using errcode='42501'/);
 assert.match(dups[0],/having count\(\*\)>1/);
 // Configure: super_admin only, audited, deletes nothing.
 const cfg=sql.match(/create or replace function public\.configure_heslb_pending_disbursement[\s\S]*?end;\$\$/);
 assert.ok(cfg,'configure RPC exists');
 assert.match(cfg[0],/role='super_admin'/);
 assert.match(cfg[0],/heslb_pending_disbursement\.intake/);
 assert.doesNotMatch(cfg[0],/delete/i,'closing never deletes records');
 assert.doesNotMatch(sqlCode,/purge|truncate|drop\s+table/i,'the migration removes nothing');
 // Public info RPC exposes the flag and nothing else.
 assert.match(sql,/jsonb_build_object\('is_open',is_open\)/);
 assert.doesNotMatch(sql.match(/create or replace function public\.heslb_pending_disbursement_info\(\)[\s\S]*?\$\$/)[0],/full_name|registration_number|form_four_index/);

 // Export audit: this module's dataset resolves to the same gate.
 assert.match(sql,/when 'heslb_pending_disbursement' then public\.is_heslb_manager\(\)/);
 assert.match(sql,/revoke all on function public\.log_data_access\(text, text, text, integer\) from public, anon, authenticated/);

 // Migration numbering: 041 is the next number after 040, and no earlier
 // migration file mentions this module (nothing deployed was rewritten).
 const migDir=path.join(ROOT,'supabase','migrations');
 const files=fs.readdirSync(migDir).filter(f=>f.endsWith('.sql')).sort();
 const numbers=files.map(f=>Number(f.slice(0,3)));
 assert.equal(new Set(numbers).size,numbers.length,'migration numbers stay unique');
 assert.ok(numbers.includes(40)&&numbers.includes(41));
 assert.equal(numbers[numbers.indexOf(40)+1],41,'041 follows 040 with no gap');
 assert.equal(files.filter(f=>f.startsWith('041_')).length,1);
 for(const f of files){
  if(f.startsWith('041_'))continue;
  assert(!read('supabase/migrations/'+f).includes('heslb_pending_disbursement'),f+' does not mention the new module');
 }
 // This migration alters/drops nothing that belongs to another module.
 assert.doesNotMatch(sqlCode,/\bdrop\s+(table|function|policy|view)\b/i);
 assert.doesNotMatch(sqlCode,/(alter|drop)\s+(table|function)\s+public\.(tuition|heslb_beneficiaries|heslb_beneficiary|loan_|student_community)/i);

 // Guard: if this is a git checkout, no migration file may be modified —
 // deployed migrations are never rewritten; only 041 may be new.
 if(fs.existsSync(path.join(ROOT,'.git'))){
  const r=cp.spawnSync('git',['status','--porcelain','--','supabase/migrations'],{cwd:ROOT,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr||'git status failed');
  const touched=r.stdout.split('\n').map(s=>s.trim()).filter(Boolean);
  for(const line of touched){
   const file=line.replace(/^(\?\?|M|A|D|\s)+/,'');
   assert.match(file,/041_heslb_pending_disbursement\.sql/,'unexpected change to a deployed migration: '+line);
   assert.ok(line.startsWith('??'),'a deployed migration was modified: '+line);
  }
 }

 // ---------------------------------------------------------------------------
 // 5. Excel export: real .xlsx, seven text columns, no formula injection
 // ---------------------------------------------------------------------------
 const w={};vm.runInNewContext(read('js/heslb-pending-excel.js'),{window:w,TextEncoder,Uint8Array,DataView});
 const bytes=w.RucusoHeslbPendingExcel.workbook([{name:'HESLB Pending Disbursement',rows:[{full_name:'=Sample Test Name',form_four_index:'S1234.0001.2000',registration_number:'RU/BAFIT/2025/0001',gender:'FEMALE',reference:'HPD-X',created_at:'2026-12-15T00:00:00Z'}]}]);
 const out=cp.spawnSync('python',['-c',`import sys,io,zipfile,xml.etree.ElementTree as E
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));s=E.fromstring(z.read('xl/worksheets/sheet1.xml'));ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
cells={c.attrib['r']:c for c in s.findall('.//s:c',ns)}
for c in cells.values():assert c.attrib['t']=='inlineStr','every cell is inline text, never a formula'
assert cells['A1'].find('.//s:t',ns).text=='S/N'
assert cells['B1'].find('.//s:t',ns).text=='Majina matatu'
assert cells['G1'].find('.//s:t',ns).text=='Imepokelewa'
assert cells['B2'].find('.//s:t',ns).text=='=Sample Test Name','a leading = stays literal text'
assert cells['C2'].find('.//s:t',ns).text=='S1234.0001.2000'
assert cells['D2'].find('.//s:t',ns).text=='RU/BAFIT/2025/0001'
assert cells['E2'].find('.//s:t',ns).text=='FEMALE'
assert cells['F2'].find('.//s:t',ns).text=='HPD-X'
assert cells['G2'].find('.//s:t',ns).text
assert s.find('s:autoFilter',ns).attrib['ref']=='A1:G2','seven columns'
`],{input:Buffer.from(bytes),encoding:'utf8'});
 assert.equal(out.status,0,out.stderr);

 console.log('HESLB pending-disbursement tests passed: valid submissions, invalid reg/index, upper-casing, mandatory fields, duplicate reg/index, closed form rejection, public bundle cannot read, unauthorized admin denied, authorized list/search/total/duplicates/606-row audited export, super-admin intake switch, RLS+grants+gates on migration 041, untouched deployed migrations, seven-column text-safe XLSX.');
})().catch(e=>{console.error(e);process.exitCode=1;});
