// Optional isolated Postgres-engine test: fabricated data only.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require(process.env.RUCUSO_PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
 create table profiles(id uuid primary key,role text,position text,ministry text,active boolean default true);
 create function public.is_super_admin()returns boolean language sql stable security definer as $$select exists(select 1 from public.profiles where id=auth.uid()and role='super_admin'and active);$$;
 create function public.can_manage_loan_pending()returns boolean language sql stable security definer as $$select public.is_super_admin()or exists(select 1 from public.profiles where id=auth.uid()and active and role='leader'and position in('minister','deputy_minister')and ministry='loans');$$;`);
 const sql=fs.readFileSync('supabase/migrations/028_loan_challenges.sql','utf8');await db.exec(sql);await db.exec(sql);const transferSql=fs.readFileSync('supabase/migrations/029_loan_transfer.sql','utf8');await db.exec(transferSql);await db.exec(transferSql);const more=fs.readFileSync('supabase/migrations/031_continuing_allocation.sql','utf8');await db.exec(more);await db.exec(more);
 const ids={};let seq=0;for(const[k,role,pos,mid]of [['super','super_admin',null,null],['minister','leader','minister','loans'],['deputy','leader','deputy_minister','loans'],['secretary','leader','ministry_secretary','loans'],['other','leader','minister','education'],['otherDeputy','leader','deputy_minister','sports'],['admin','admin',null,null],['student','student',null,null]]){ids[k]='00000000-0000-0000-0000-'+String(++seq).padStart(12,'0');await db.query('insert into profiles(id,role,position,ministry)values($1,$2,$3,$4)',[ids[k],role,pos,mid]);}
 async function who(key,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[key]||'']);await db.exec('set role '+role);}
 const payload=(mask,id)=>({full_name:'Sample Student Name',registration_number:' ru / bafit / 2024 / '+String(id).padStart(3,'0'),index_number:'s5230.'+String(id).padStart(4,'0')+'.2021',phone:'0624847729',missing_sims_allocation:!!(mask&1),missing_tuition_disbursement:!!(mask&2),missing_boom_disbursement:!!(mask&4),beneficiary_confirmed:true,consent:true,all_resolved:false});
 const save=async(p,receipt)=>(await db.query('select public.save_loan_challenge($1::jsonb,$2,$3)as r',[JSON.stringify(p),receipt?.reference||null,receipt?.tracking_token||null])).rows[0].r;
 const list=async(group='all',before=null,snapshot=null)=>(await db.query('select public.list_loan_challenges($1,$2,$3,$4)as r',[group,before?.created_at||null,before?.id||null,snapshot])).rows[0].r;
 await who(null,'anon');const receipts=[];for(let mask=1;mask<8;mask++)receipts.push(await save(payload(mask,mask)));
 for(const[field,value,code]of [['phone','0824847729','INVALID_PHONE'],['phone','+255624847729','INVALID_PHONE'],['phone','072484772','INVALID_PHONE'],['phone','07248477290','INVALID_PHONE'],['index_number','S/P5230.0178.2021','INVALID_INDEX'],['index_number','S5230/0178/2021','INVALID_INDEX'],['registration_number','RU.BAFIT.2024.007','INVALID_REG'],['registration_number','RU/BAFIT/24/007','INVALID_REG'],['full_name','Two Names','INVALID_NAME'],['beneficiary_confirmed',false,'CONSENT_REQUIRED'],['consent',false,'CONSENT_REQUIRED'],['missing_sims_allocation','true','INVALID_GROUPS']])await assert.rejects(save({...payload(7,8),[field]:value}),new RegExp(code));
 await assert.rejects(save(payload(0,8)),/SELECT_GROUP/);await assert.rejects(save(payload(7,7)),/USE_EXISTING_RECEIPT/);
 const read=async(ref,token)=>(await db.query('select public.read_loan_challenge($1,$2)as r',[ref,token])).rows[0].r;
 assert.equal(await read(receipts[6].reference,'ffffffff-ffff-ffff-ffff-ffffffffffff'),null);
 const owner=await read(receipts[6].reference,receipts[6].tracking_token);assert.equal(owner.registration_number,'RU/BAFIT/2024/007');assert.equal(owner.index_number,'S5230.0007.2021');assert.equal(owner.phone,'0624847729');assert(!('tracking_token'in owner));
 for(const table of ['loan_challenges','loan_challenge_settings'])await assert.rejects(db.query('select * from '+table),e=>e.code==='42501');await assert.rejects(list(),e=>e.code==='42501');
 for(const key of ['minister','deputy','super']){await who(key);const totals=(await db.query('select public.loan_challenge_totals()as r')).rows[0].r;assert.deepEqual(totals,{all:7,sims:4,tuition:4,boom:4,transfer:0,continuing:0});assert.equal((await list()).rows.length,7);for(const group of ['sims','tuition','boom']){const rows=(await list(group)).rows;assert.equal(rows.length,4);assert(rows.some(r=>r.reference===receipts[6].reference));assert(rows.every(r=>!('tracking_token'in r)));}}
 for(const key of ['secretary','other','otherDeputy','admin','student']){await who(key);await assert.rejects(list(),e=>e.code==='42501');await assert.rejects(db.query('select public.loan_challenge_totals()'),e=>e.code==='42501');await assert.rejects(db.query('select * from loan_challenges'),e=>e.code==='42501');await assert.rejects(db.query('select public.configure_loan_challenges(false)'),e=>e.code==='42501');}
 await who(null,'anon');await assert.rejects(save({...payload(7,7),phone:'0722222222'},{...receipts[6],tracking_token:receipts[5].tracking_token}),/INVALID_RECEIPT/);
 await assert.rejects(save(payload(7,8),receipts[6]),/IDENTITY_IMMUTABLE/);
 const updated=await save({...payload(2,7),phone:'0722222222'},receipts[6]);assert.equal(updated.reference,receipts[6].reference);assert.equal((await read(updated.reference,updated.tracking_token)).phone,'0722222222');
 await save({...payload(2,7),all_resolved:true},receipts[6]);await who('minister');assert.equal((await list('tuition')).total,3);assert.equal((await list()).total,7);
 // More than one page, stable cursor/snapshot and no duplicated IDs.
 await db.exec('reset role');for(let i=10;i<215;i++)await db.query("insert into loan_challenges(full_name,registration_number,index_number,phone,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,beneficiary_confirmed,consent)values('Synthetic Student Name',$1,$2,'0722222222',true,true,true,true,true)",['RU/TEST/2024/'+i,'P1234.'+String(i).padStart(4,'0')+'.2021']);
 await who('minister');const first=await list();assert.equal(first.rows.length,200);await who(null,'anon');await save(payload(7,300));await who('deputy');const second=await list('all',first.rows.at(-1),first.snapshot);const union=[...first.rows,...second.rows];assert.equal(union.length,212);assert.equal(new Set(union.map(r=>r.id)).size,212);
 await who(null,'anon');
 await assert.rejects(save({...payload(0,400),missing_transfer:true}),/INVALID_GENDER/);
 await assert.rejects(save({...payload(0,400),missing_transfer:true,gender:'X'}),/INVALID_GENDER/);
 await assert.rejects(save({...payload(0,400),missing_transfer:'true',gender:'M'}),/INVALID_GROUPS/);
 const transfer=await save({...payload(0,400),missing_transfer:true,gender:'F'});
 assert.equal((await read(transfer.reference,transfer.tracking_token)).gender,'F');
 await assert.rejects(save({...payload(1,401),index_number:'S5230.0400.2021'}),/USE_EXISTING_RECEIPT/);
 await assert.rejects(save({...payload(1,400),index_number:'S5230.0401.2021'}),/USE_EXISTING_RECEIPT/);
 // An older client omitting the new fields must retain existing transfer/gender.
 await save(payload(1,400),transfer);assert.equal((await read(transfer.reference,transfer.tracking_token)).missing_transfer,true);
 for(const key of ['minister','deputy','super']){await who(key);const page=await list('transfer');assert.equal(page.total,1);assert.equal(page.rows[0].gender,'F');assert(!('tracking_token'in page.rows[0]));}
 for(const key of ['secretary','other','admin','student']){await who(key);await assert.rejects(list('transfer'),e=>e.code==='42501');}
 await who(null,'anon');await save({...payload(0,400),all_resolved:true,missing_transfer:false,gender:'F'},transfer);
 await who('deputy');assert.equal((await list('transfer')).total,0);
 await who(null,'anon');
 await assert.rejects(save({...payload(0,600),missing_continuing_allocation:true}),/INVALID_GENDER/);
 await assert.rejects(save({...payload(0,600),missing_continuing_allocation:'true',gender:'M'}),/INVALID_GROUPS/);
 const cc=await save({...payload(0,600),missing_continuing_allocation:true,gender:'F'});
 assert.match(cc.reference,/^RUCU-[0-9]{4}-[0-9]{2}-[0-9]{2}-[A-F0-9]{12}$/);
 await assert.rejects(save({...payload(1,601),index_number:'S5230.0600.2021'}),/USE_EXISTING_RECEIPT/);
 await assert.rejects(save({...payload(1,600),index_number:'S5230.0601.2021'}),/USE_EXISTING_RECEIPT/);
 for(let mask=1;mask<16;mask++)await save({...payload(mask&7,600+mask),missing_transfer:!!(mask&8),missing_continuing_allocation:true,gender:'M'});
 for(const key of ['minister','deputy','super']){await who(key);const rows=(await list('continuing')).rows;assert.equal(rows.length,16);assert(rows.every(r=>r.gender&&r.missing_continuing_allocation&&!('tracking_token'in r)));}
 for(const key of ['secretary','other','admin','student']){await who(key);await assert.rejects(list('continuing'),e=>e.code==='42501');}
 await who(null,'anon');await save(payload(1,600),cc);assert.equal((await read(cc.reference,cc.tracking_token)).missing_continuing_allocation,true);
 await save({...payload(0,600),missing_continuing_allocation:false,all_resolved:true,gender:'F'},cc);
 await who('deputy');assert.equal((await list('continuing')).total,15);
 await assert.rejects(db.query('select public.configure_loan_challenges(false)'),e=>e.code==='42501');await who('super');await db.exec('select public.configure_loan_challenges(false)');await who(null,'anon');await assert.rejects(save(payload(1,301)),/INTAKE_CLOSED/);await assert.rejects(save(payload(1,7),receipts[6]),/INTAKE_CLOSED/);assert((await read(receipts[6].reference,receipts[6].tracking_token)));
 console.log('Loan challenges Postgres: all seven overlapping combinations, strict formats, 06/07 phones, duplicate protection, secret-only updates, immutable IDs, resolution, role isolation, TRANSFER-only/M-F validation/duplicate isolation/legacy-client updates and five group counts, cursor export pages, closure and repeatable migration passed.');
 }finally{await db.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
