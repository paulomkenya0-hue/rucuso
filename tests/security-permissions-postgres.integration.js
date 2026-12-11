// Optional isolated PostgreSQL engine test. Synthetic users and files only.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require(process.env.RUCUSO_PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
 create table auth.users(id uuid primary key,encrypted_password text);
 create table public.profiles(id uuid primary key,active boolean default true,role text,position text,ministry_id uuid,permissions jsonb default '{}',must_change_password boolean not null default false);
 create table leadership_positions(key text primary key,active boolean default true,sees_all_ministries boolean);
 insert into leadership_positions values('president',true,true),('minister',true,false);
 create table ministries(id uuid primary key,name text,active boolean default true);
 insert into ministries values('00000000-0000-0000-0000-000000000099','WIZARA YA MIKOPO NA UWEZESHAJI',true);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema public,auth,storage to anon,authenticated;
 grant select,insert,update,delete on storage.objects to authenticated;
 create function public.is_staff()returns boolean language sql security definer as $$select exists(select 1 from profiles where id=auth.uid()and active);$$;
 create policy legacy_storage_read on storage.objects for select to authenticated using(true);
 create policy legacy_storage_write on storage.objects for all to authenticated using(public.is_staff())with check(public.is_staff());
 create policy own_profile_read on profiles for select to authenticated using(id=auth.uid());
 alter table profiles enable row level security;grant select on profiles to authenticated;`);
 for(const table of ['academic_years','faculties','departments','programmes'])await db.exec(`create table ${table}(id integer primary key,name text);alter table ${table} enable row level security;grant select,insert,update,delete on ${table} to authenticated;grant select on ${table} to anon;create policy legacy_read on ${table} for select using(true);create policy legacy_write on ${table} for all using(public.is_staff())with check(public.is_staff());insert into ${table} values(1,'Synthetic');`);
 const ids={};let counter=1;for(const[k,role,position,flags]of [['super','super_admin',null,{}],['leader','leader','minister',{}],['executive','leader','president',{}],['docs','admin',null,{manage_documents:true}],['settings','admin',null,{manage_settings:true}],['student','student',null,{}],['forced','super_admin',null,{}]]){ids[k]='00000000-0000-0000-0000-'+String(counter++).padStart(12,'0');await db.query('insert into auth.users values($1,$2)',[ids[k],'synthetic-auth-hash-'+k]);await db.query('insert into profiles(id,role,position,permissions,ministry_id,must_change_password)values($1,$2,$3,$4,$5,$6)',[ids[k],role,position,JSON.stringify(flags),'00000000-0000-0000-0000-000000000099',k==='forced']);}
 const sql=fs.readFileSync('supabase/migrations/032_security_permissions.sql','utf8');await db.exec(sql);await db.exec(sql);
 async function who(k,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[k]||'']);await db.exec('set role '+role);}
 const scalar=async sql=>(await db.query(sql)).rows[0];
 await who(null,'anon');await assert.rejects(db.query('select public.clear_must_change_password()'),e=>e.code==='42501');await assert.rejects(db.query('select * from staff_password_change_guards'),e=>e.code==='42501');assert.equal((await db.query('select * from programmes')).rows.length,1);
 await who('leader');assert.equal((await scalar('select public.is_heslb_manager()as ok')).ok,true);await who('executive');assert.equal((await scalar('select public.is_heslb_manager()as ok')).ok,false);
 await who('forced');await assert.rejects(db.query('select public.clear_must_change_password()'),/PASSWORD_CHANGE_REQUIRED/);assert.deepEqual(await scalar('select public.is_staff()as staff,public.is_super_admin()as super,public.has_permission(\'manage_settings\')as allowed'),{staff:false,super:false,allowed:false});assert.equal((await db.query('select must_change_password from profiles')).rows[0].must_change_password,true);
 await db.exec('reset role');await assert.rejects(db.query('update profiles set must_change_password=false where id=$1',[ids.forced]),/PASSWORD_CHANGE_REQUIRED/);
 await db.query('update auth.users set encrypted_password=$2 where id=$1',[ids.forced,'synthetic-password-after-auth-update']);
 // Reapplying must not replace the original fingerprint with the new one.
 await db.exec(sql);await who('forced');await db.exec('select public.clear_must_change_password()');assert.equal((await scalar('select public.is_super_admin()as ok')).ok,true);
 // Password reset takes a fresh snapshot. Simulates Auth reset followed by the profile flag.
 await db.exec('reset role');await db.query('update auth.users set encrypted_password=$2 where id=$1',[ids.forced,'synthetic-new-temporary-password']);await db.query('update profiles set must_change_password=true where id=$1',[ids.forced]);await who('forced');await assert.rejects(db.query('select public.clear_must_change_password()'),/PASSWORD_CHANGE_REQUIRED/);
 await db.exec('reset role');const fresh='00000000-0000-0000-0000-000000000088';await db.query('insert into auth.users values($1,$2)',[fresh,'synthetic-fresh-temp']);await db.query("insert into profiles(id,role,must_change_password)values($1,'leader',true)",[fresh]);assert.equal((await db.query('select * from staff_password_change_guards where profile_id=$1',[fresh])).rows.length,1);
 for(const k of ['leader','executive','student','forced','docs']){await who(k);for(const table of ['academic_years','faculties','departments','programmes']){assert.equal((await db.query(`select * from ${table}`)).rows.length,1);await assert.rejects(db.query(`insert into ${table} values(2,'Blocked')`),e=>e.code==='42501');assert.equal((await db.query(`update ${table} set name='Wrong'where id=1 returning id`)).rows.length,0);assert.equal((await db.query(`delete from ${table} where id=1 returning id`)).rows.length,0);}}
 for(const k of ['settings','super']){await who(k);await db.exec("insert into programmes values(2,'Allowed');update programmes set name='Changed'where id=2;delete from programmes where id=2;");}
 for(const k of ['leader','executive','settings','student','forced']){await who(k);for(const bucket of ['leader-photos','rucu-documents'])await assert.rejects(db.query('insert into storage.objects(bucket_id,name)values($1,$2)',[bucket,'blocked.png']),e=>e.code==='42501');}
 await who('docs');await db.exec("insert into storage.objects(bucket_id,name)values('rucu-documents','allowed.pdf')");await assert.rejects(db.exec("insert into storage.objects(bucket_id,name)values('leader-photos','blocked.png')"),e=>e.code==='42501');
 await who('super');await db.exec("insert into storage.objects(bucket_id,name)values('leader-photos','photo.webp')");
 await who('leader');assert.equal((await db.query("update storage.objects set name='tampered'where bucket_id='leader-photos'returning id")).rows.length,0);assert.equal((await db.query("delete from storage.objects where bucket_id='rucu-documents'returning id")).rows.length,0);
 // Unrelated buckets retain their existing policy; the extra rule grants nothing by itself.
 await db.exec("insert into storage.objects(bucket_id,name)values('other-existing-bucket','unchanged.png')");
 console.log('Security Postgres passed: bypass blocked, actual Auth change required, repeat migration safe, reset/insert snapshots, forced-role denial, least-privilege storage/reference writes and public reference reads.');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
