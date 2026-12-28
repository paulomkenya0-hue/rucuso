// Fabricated local identities only; never contacts the production database.
// RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/heslb-pending-postgres.integration.js
//
// Exercises migration 041 against a real (isolated) PostgreSQL engine:
// upper-cased storage, validation, duplicate registration/index detection,
// idempotent retries, RLS + grant denial for anon and for unauthorized staff,
// authorized list/search/duplicates, super-admin-only closure that preserves
// records, and the export audit case added to log_data_access().
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require(process.env.RUCUSO_PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
 create table public.profiles(id uuid primary key,full_name text,role text,position text,ministry_id uuid,active boolean default true,must_change_password boolean default false,permissions jsonb default '{}'::jsonb);
 create table public.audit_logs(id uuid primary key default gen_random_uuid(),actor_id uuid,actor_label text,action text,details text,created_at timestamptz default now());
 create or replace function public.is_heslb_manager()returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and(role='super_admin'or(role='admin'and permissions->>'manage_heslb_beneficiaries'='true')))$$;
 create or replace function public.is_staff()returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role in('super_admin','admin','leader'))$$;
 -- Stubs for the sibling gates named in log_data_access()'s dataset CASE. The
 -- expression is planned as a whole, so every branch's function must exist even
 -- though only the heslb_pending_disbursement branch ever runs here.
 create or replace function public.is_super_admin()returns boolean language sql stable as $$select false$$;
 create or replace function public.has_permission(p text)returns boolean language sql stable as $$select false$$;
 create or replace function public.is_executive_leader()returns boolean language sql stable as $$select false$$;
 create or replace function public.can_manage_sports()returns boolean language sql stable as $$select false$$;
 create or replace function public.can_manage_loan_pending()returns boolean language sql stable as $$select false$$;
 create or replace function public.can_manage_loan_challenges()returns boolean language sql stable as $$select false$$;
 create or replace function public.can_manage_tuition_signing()returns boolean language sql stable as $$select false$$;
 grant all on public.audit_logs to anon,authenticated;
 grant usage on schema auth to anon,authenticated;`);
 const sql=fs.readFileSync('supabase/migrations/041_heslb_pending_disbursement.sql','utf8');
 await db.exec(sql);await db.exec(sql); // repeatable: applied twice on purpose
 const ids={};let seq=0;
 const uuid=()=>String(++seq).padStart(8,'0')+'-0000-4000-8000-000000000000';
 for(const[key,role,perms]of[['super','super_admin','{}'],['manager','admin','{"manage_heslb_beneficiaries":true}'],['plain','admin','{}'],['student','student','{}']]){
  ids[key]=uuid();
  await db.query('insert into public.profiles(id,full_name,role,active,permissions)values($1,$2,$3,true,$4::jsonb)',[ids[key],key,role,perms]);
 }
 async function who(key,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[key]||'']);await db.exec('set role '+role);}
 const asSuper=async()=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub','',false)");};
 const submit=async(p,key)=>(await db.query('select public.submit_heslb_pending_disbursement($1::jsonb,$2::uuid)as receipt',[JSON.stringify(p),key])).rows[0].receipt;
 const list=async(q='')=>(await db.query('select public.list_heslb_pending_disbursement($1)as data',[q])).rows[0].data;
 const key=()=>uuid();

 // --- Anonymous intake: normalised, upper-cased, idempotent ---
 await who(null,'anon');
 assert.equal((await db.query('select public.heslb_pending_disbursement_info()i')).rows[0].i.is_open,true,'the public flag is readable');
 const payload={full_name:' paulo   mahende gaitirya ',registration_number:' ru / bafit /2025/0001 ',form_four_index:' s1234.0001.2000 ',gender:'m',first_disbursement_pending:true,transfer_pending:true};
 const first=await submit(payload,key());
 assert.equal(first.already_saved,false);
 assert.match(first.reference,/^HPD-2026-27-[A-Z0-9]{12}$/);
 // --- Missing mandatory fields and bad formats are refused server-side ---
 const badKey=key();
 const base={...payload,registration_number:'RU/FASS/2025/007',form_four_index:'P1234.0002.2000',full_name:'Jane Sample Doe'};
 for(const[field,value,code]of[
  ['full_name','Two Names','INVALID_NAME'],
  ['registration_number','BAFIT/2025/0001','INVALID_REG'],
  ['registration_number','RU/BAFIT/2025','INVALID_REG'],
  ['form_four_index','S/P1234.0001.2000','INVALID_INDEX'],
  ['form_four_index','1234.0001.2000','INVALID_INDEX'],
  ['gender','','INVALID_GENDER'],
  ['gender','X','INVALID_GENDER'],
  ['transfer_pending',false,'CONFIRMATION_REQUIRED'],
  ['first_disbursement_pending',false,'CONFIRMATION_REQUIRED']]){
  await assert.rejects(submit({...base,[field]:value},key()),new RegExp(code),code+' for '+field);
 }
 assert.equal((await db.query('select public.heslb_pending_disbursement_info()i')).rows[0].i.is_open,true,'a rejected submission never closes anything');

 // --- Stored row is upper-cased with both confirmations ---
 await asSuper();
 const stored=(await db.query('select * from public.heslb_pending_disbursement_submissions')).rows;
 assert.equal(stored.length,1,'only the valid submission landed');
 const row=stored[0];
 assert.equal(row.full_name,'PAULO MAHENDE GAITIRYA');
 assert.equal(row.registration_number,'RU/BAFIT/2025/0001');
 assert.equal(row.form_four_index,'S1234.0001.2000');
 assert.equal(row.gender,'MALE','the single-letter gender maps to MALE');
 assert.equal(row.first_disbursement_pending,true);
 assert.equal(row.transfer_pending,true);
 assert.ok(row.created_at&&row.reference);

 // --- Idempotent retry returns the same reference; changed payload refuses ---
 await who(null,'anon');
 // A fresh key for a student who already submitted is a duplicate, not an overwrite.
 await assert.rejects(submit({...payload},key()),/DUPLICATE_REG/,'a new key for the same student is a duplicate');
 const retryPayload={full_name:'Reymond Kimaro Shoo',registration_number:'RU/DED/2025/008',form_four_index:'S8888.0006.2021',gender:'f',first_disbursement_pending:true,transfer_pending:true};
 const retryKey=key();
 const r1=await submit(retryPayload,retryKey);
 assert.equal(r1.already_saved,false);
 const r2=await submit(retryPayload,retryKey);
 assert.equal(r2.already_saved,true);
 assert.equal(r2.reference,r1.reference,'the retry returns the first reference');
 await assert.rejects(submit({...retryPayload,gender:'m'},retryKey),/REQUEST_CHANGED/);

 // --- Duplicate detection: registration number and Form Four Index Number ---
 const other=await submit({...base},key());
 assert.match(other.reference,/^HPD-/);
 await assert.rejects(submit({...base,form_four_index:'S9999.0009.2000'},key()),/DUPLICATE_REG/,'the same registration number is refused');
 await assert.rejects(submit({...base,registration_number:'RU/LAW/2025/009'},key()),/DUPLICATE_INDEX/,'the same index number is refused');

 // --- Public users can neither read nor write the submissions ---
 await who(null,'anon');
 for(const stmt of[
  'select * from public.heslb_pending_disbursement_submissions',
  "update public.heslb_pending_disbursement_submissions set full_name='HACKED'",
  'delete from public.heslb_pending_disbursement_submissions',
  'select public.list_heslb_pending_disbursement()',
  'select public.heslb_pending_disbursement_duplicates()',
  'select public.configure_heslb_pending_disbursement(false)',
  'select public.can_manage_heslb_pending_disbursement()'])await assert.rejects(db.query(stmt),e=>e.code==='42501','anon must be refused: '+stmt);
 const info=(await db.query('select public.heslb_pending_disbursement_info()i')).rows[0].i;
 assert.deepEqual(Object.keys(info),['is_open'],'the public flag carries nothing else');

 // --- Unauthorized staff: no list, no duplicates, no switch, no table ---
 for(const whoKey of['plain','student']){
  await who(whoKey);
  assert.equal((await db.query('select public.can_manage_heslb_pending_disbursement()ok')).rows[0].ok,false,whoKey+' cannot manage');
  for(const stmt of[
   'select public.list_heslb_pending_disbursement()',
   'select public.heslb_pending_disbursement_duplicates()',
   'select public.configure_heslb_pending_disbursement(true)',
   'select * from public.heslb_pending_disbursement_submissions'])await assert.rejects(db.query(stmt),e=>e.code==='42501',whoKey+' refused: '+stmt);
 }

 // --- Authorized HESLB manager: list, search, no attestation internals ---
 await who('manager');
 assert.equal((await db.query('select public.can_manage_heslb_pending_disbursement()ok')).rows[0].ok,true);
 const page=await list();
 assert.equal(page.total,3,'three submissions exist (Paulo, Jane, Reymond) before the duplicate-name row');
 assert.equal(page.rows.length,3);
 for(const r of page.rows){
  assert(!Object.hasOwn(r,'submission_key'),'the idempotency key is never listed');
  assert(!Object.hasOwn(r,'first_disbursement_pending'),'attestation internals stay server-side');
  assert(!Object.hasOwn(r,'transfer_pending'));
  for(const field of['full_name','registration_number','form_four_index','gender','created_at','reference'])assert.ok(Object.hasOwn(r,field),field+' is listed');
 }
 assert.equal((await list('jane')).total,1,'search by name');
 assert.equal((await list('RU/FASS/2025/007')).total,1,'search by registration number');
 assert.equal((await list('p1234.0002.2000')).total,1,'search by index number, case-insensitive');
 assert.equal((await list('nobody-here')).total,0);
 // The manager may not close the intake: that switch is super_admin only.
 await assert.rejects(db.query('select public.configure_heslb_pending_disbursement(false)'),e=>e.code==='42501');

 // --- Duplicate warnings: same full name under two registration numbers ---
 await asSuper();
 await db.query("insert into public.heslb_pending_disbursement_submissions(submission_key,full_name,registration_number,form_four_index,gender,first_disbursement_pending,transfer_pending)values($1,'PAULO MAHENDE GAITIRYA','RU/ICT-ENG/2025/003','S7777.0003.2024','MALE',true,true)",[key()]);
 await who('manager');
 const dups=(await db.query('select public.heslb_pending_disbursement_duplicates()as data')).rows[0].data;
 assert.equal(dups.length,1,'exactly one duplicate group');
 assert.equal(dups[0].field,'full_name');
 assert.equal(dups[0].n,2);
 assert.equal(dups[0].refs.length,2,'both references are reported');
 for(const ref of dups[0].refs)assert.match(ref,/^HPD-2026-27-/);

 // --- Closure: super_admin only, rejects new submissions, deletes nothing ---
 await who('super');
 assert.equal((await db.query('select public.can_manage_heslb_pending_disbursement()ok')).rows[0].ok,true);
 await db.query('select public.configure_heslb_pending_disbursement(false)');
 await who(null,'anon');
 assert.equal((await db.query('select public.heslb_pending_disbursement_info()i')).rows[0].i.is_open,false);
 const closedPayload={...payload,registration_number:'RU/LAW/2025/010',form_four_index:'S1111.0004.2023'};
 await assert.rejects(submit(closedPayload,key()),/INTAKE_CLOSED/,'a closed form rejects new submissions');
 await asSuper();
 assert.equal((await db.query('select count(*)::int n from public.heslb_pending_disbursement_submissions')).rows[0].n,4,'closing deletes nothing (Paulo, Jane, Reymond, duplicate-name row)');
 // A brand-new submission after closure is refused and stores nothing.
 await who(null,'anon');
 await assert.rejects(submit({...payload,registration_number:'RU/DED/2025/002',form_four_index:'S2222.0005.2022'},key()),/INTAKE_CLOSED/);
 await asSuper();
 assert.equal((await db.query('select count(*)::int n from public.heslb_pending_disbursement_submissions')).rows[0].n,4,'a refused submission stores nothing');
 // Re-opening restores intake without touching stored records.
 await who('super');
 await db.query('select public.configure_heslb_pending_disbursement(true)');
 await who(null,'anon');
 const reopened=await submit({...payload,registration_number:'RU/DED/2025/002',form_four_index:'S2222.0005.2022'},key());
 assert.match(reopened.reference,/^HPD-/);

 // --- Export audit: the new dataset case resolves to the same gate ---
 await who('super');
 assert.equal((await db.query("select public.log_data_access('export','heslb_pending_disbursement','requested',3)as n")).rows[0].n,1,'an authorized export is logged');
 await who('manager');
 assert.equal((await db.query("select public.log_data_access('export','heslb_pending_disbursement','prepared',3)as n")).rows[0].n,1,'the HESLB manager may export');
 await who('plain');
 assert.equal((await db.query("select public.log_data_access('export','heslb_pending_disbursement','requested')as n")).rows[0].n,-1,'an unauthorized staff member is refused with -1');
 await who('student');
 assert.equal((await db.query("select public.log_data_access('export','heslb_pending_disbursement','requested')as n")).rows[0].n,-1,'a student is refused and writes no row');
 await asSuper();
 const actions=(await db.query("select action from public.audit_logs")).rows.map(r=>r.action);
 assert.ok(actions.includes('data_export.heslb_pending_disbursement.requested'));
 assert.ok(actions.includes('data_export.heslb_pending_disbursement.prepared'));
 assert.ok(actions.includes('data_export.heslb_pending_disbursement.denied'),'the refusal itself is audited');
 assert.ok(actions.includes('heslb_pending_disbursement.intake'),'opening/closing is audited');
 await assert.rejects(db.query("select public.log_data_access('delete','heslb_pending_disbursement','requested')"),e=>e.code==='22023','bad operation still refused');

 console.log('PostgreSQL passed: repeatable migration, upper-cased storage, validation, duplicate reg/index, idempotent retry, RLS+grant denial for anon and staff, authorized list/search/duplicates, super-admin closure preserving records, export audit cases.');
 }finally{await db.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
