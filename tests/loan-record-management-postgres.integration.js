// Synthetic records only: no live project or student data is contacted.
const fs=require('node:fs'),assert=require('node:assert/strict');
const{PGlite}=require(process.env.RUCUSO_PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
 create table profiles(id uuid primary key,full_name text,role text,position text,ministry text,active boolean default true,must_change_password boolean default false);
 create table audit_logs(actor_id uuid,actor_label text,action text,details text);
 alter table audit_logs enable row level security;revoke all on audit_logs from public,anon,authenticated;
 create function public.is_super_admin()returns boolean language sql stable security definer as $$select exists(select 1 from public.profiles where id=auth.uid()and role='super_admin'and active and not must_change_password);$$;
 create function public.can_manage_loan_pending()returns boolean language sql stable security definer as $$select public.is_super_admin()or exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role='leader'and position in('minister','deputy_minister')and ministry='loans');$$;`);
 const ids={};let seq=1;for(const[k,role,pos,mid]of [['super','super_admin',null,null],['minister','leader','minister','loans'],['deputy','leader','deputy_minister','loans'],['secretary','leader','ministry_secretary','loans'],['other','leader','minister','education'],['student','student',null,null]]){ids[k]='00000000-0000-0000-0000-'+String(seq++).padStart(12,'0');await db.query('insert into profiles(id,full_name,role,position,ministry)values($1,$2,$3,$4,$5)',[ids[k],'Synthetic '+k,role,pos,mid]);}
 for(const file of ['028_loan_challenges.sql','029_loan_transfer.sql','031_continuing_allocation.sql','033_loan_record_management.sql','033_loan_record_management.sql','034_loan_admin_search.sql','034_loan_admin_search.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 async function who(k,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[k]||'']);await db.exec('set role '+role);}
 const payload=(id,phone='0622222222')=>({full_name:'Synthetic Student Name',registration_number:'RU/TEST/2024/'+String(id).padStart(3,'0'),index_number:'S1234.'+String(id).padStart(4,'0')+'.2024',phone,gender:'F',missing_continuing_allocation:true,missing_transfer:true,missing_sims_allocation:true,missing_tuition_disbursement:true,missing_boom_disbursement:true,all_resolved:false,beneficiary_confirmed:true,consent:true});
 const save=async(p,r)=>(await db.query('select public.save_loan_challenge($1,$2,$3)as r',[JSON.stringify(p),r?.reference||null,r?.tracking_token||null])).rows[0].r;
 const open=async(ref,phone)=>(await db.query('select public.open_loan_challenge($1,$2)as r',[ref,phone])).rows[0].r;
 const remove=async(id,ref)=>db.query('select public.delete_loan_challenge($1,$2)',[id,ref]);
 await who(null,'anon');const a=await save(payload(7)),b=await save(payload(42));
 assert.deepEqual(await open(a.reference,'0722222222'),{error:'INVALID_REFERENCE_OR_PHONE'});
 const opened=await open(a.reference.toLowerCase(),'06 2222 2222');assert.equal(opened.record.full_name,'Synthetic Student Name');assert(!('tracking_token'in opened.record));assert(!('id'in opened.record));assert.equal(opened.tracking_token,a.tracking_token);
 await assert.rejects(db.query('select * from loan_edit_attempts'),e=>e.code==='42501');await assert.rejects(db.query('select * from loan_challenges'),e=>e.code==='42501');
 const corrected=await save({...payload(8,'0722222222'),full_name:'Corrected Student Name'},a);assert.equal(corrected.reference,a.reference);assert.notEqual(corrected.tracking_token,a.tracking_token);await assert.rejects(save(payload(8),a),/INVALID_RECEIPT/);
 assert.deepEqual(await open(a.reference,'0622222222'),{error:'INVALID_REFERENCE_OR_PHONE'});assert.equal((await open(a.reference,'0722222222')).record.registration_number,'RU/TEST/2024/008');
 await assert.rejects(save(payload(42),corrected),/USE_EXISTING_RECEIPT/);await assert.rejects(save({...payload(8),index_number:payload(42).index_number},corrected),/USE_EXISTING_RECEIPT/);
 await assert.rejects(save(payload(8),{...a,tracking_token:b.tracking_token}),/INVALID_RECEIPT/);
 // Ten wrong guesses commit their counts. Unknown reference and wrong phone share one response.
 for(let n=0;n<10;n++)assert.equal((await open(b.reference,'0722222222')).error,'INVALID_REFERENCE_OR_PHONE');assert.equal((await open(b.reference,'0622222222')).error,'SLOW_DOWN');
 assert.equal((await open('HLC-UNKNOWN','0622222222')).error,'INVALID_REFERENCE_OR_PHONE');
 await db.exec('reset role');assert((await db.query('select max(attempts)as n from loan_edit_attempts')).rows[0].n===11);
 await who('super');await db.exec('select configure_loan_challenges(false)');await who(null,'anon');await assert.rejects(save(payload(9),a),/INTAKE_CLOSED/);await who('super');await db.exec('select configure_loan_challenges(true)');
 const list=async()=>(await db.query("select public.list_loan_challenges('all',null,null,null)as r")).rows[0].r;
 const row=(await list()).rows.find(r=>r.reference===a.reference);
 for(const k of ['secretary','other','student']){await who(k);await assert.rejects(remove(row.id,a.reference),e=>e.code==='42501');}
 await who(null,'anon');await assert.rejects(remove(row.id,a.reference),e=>e.code==='42501');
 await who('minister');await assert.rejects(remove(row.id,b.reference),/RECORD_NOT_FOUND/);await remove(row.id,a.reference);assert.equal((await list()).total,1);
 await db.exec('reset role');const audit=(await db.query('select * from audit_logs')).rows;assert.equal(audit.length,1);assert.equal(audit[0].action,'loan_challenge_deleted');assert(audit[0].details.includes(a.reference));assert(!audit[0].details.includes('0722222222'));assert.equal(audit[0].actor_id,ids.minister);
 await who(null,'anon');assert.equal((await open(a.reference,'0722222222')).error,'INVALID_REFERENCE_OR_PHONE');const again=await save(payload(8,'0722222222'));assert.notEqual(again.reference,a.reference);
 for(const k of ['deputy','super']){await who(k);const r=(await list()).rows.find(r=>r.reference!==(k==='deputy'?b.reference:again.reference));await remove(r.id,r.reference);}
 await who(null,'anon');let faraway;for(let id=1000;id<1205;id++){const p=payload(id,id===1204?'0724999999':'0622222222');if(id===1204){p.full_name='Faraway Name Student';p.missing_transfer=false;}const ref=await save(p);if(id===1204)faraway=ref;}
 const search=async(q='',group='all',before=null,snapshot=null)=>(await db.query('select public.search_loan_challenges($1,$2,$3,$4,$5)as r',[group,q,before?.created_at||null,before?.id||null,snapshot])).rows[0].r;
 await assert.rejects(search('faraway'),e=>e.code==='42501');
 for(const k of ['student','secretary','other']){await who(k);await assert.rejects(search('faraway'),e=>e.code==='42501');}
 for(const k of ['minister','deputy','super']){await who(k);for(const q of ['faraway student','student faraway','RU/TEST/2024/1204','S1234.1204.2024','0724999999',faraway.reference.toLowerCase()]){const r=await search(q);assert.equal(r.total,1,q);assert.equal(r.rows[0].reference,faraway.reference);assert(!('tracking_token'in r.rows[0]));}assert.equal((await search('faraway','transfer')).total,0);assert.equal((await search('faraway','continuing')).total,1);}
 assert.equal((await search('%')).total,0);assert.equal((await search('_')).total,0);assert.equal((await search("' OR true --")).total,0);await assert.rejects(search('x'.repeat(101)),/INVALID_SEARCH/);await assert.rejects(search('','invalid'),/INVALID_FILTER/);
 const firstSearch=await search('student');assert.equal(firstSearch.rows.length,200);await who(null,'anon');await save(payload(1250));await who('minister');const secondSearch=await search('student','all',firstSearch.rows.at(-1),firstSearch.snapshot);assert.equal(firstSearch.total,205);assert.equal(secondSearch.total,205);assert.equal(new Set([...firstSearch.rows,...secondSearch.rows].map(r=>r.id)).size,205);
 console.log('Loan record management Postgres: original-phone lookup, private token recovery, strict duplicate-safe identity edits, committed guess limits, role-gated audited deletion, invalid old receipts and registration after deletion, authorized full-register multi-field search, group intersection and cursor search export passed.');
 }finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
