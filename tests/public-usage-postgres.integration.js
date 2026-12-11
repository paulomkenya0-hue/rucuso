// Synthetic isolated PostgreSQL only; never connects to production.
const fs=require('node:fs'),assert=require('node:assert/strict');
const{PGlite}=require(process.env.RUCUSO_PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec('create role anon;create role authenticated;');
 const sql=fs.readFileSync('supabase/migrations/036_public_usage_counters.sql','utf8');await db.exec(sql);
 const sid='11111111-1111-4111-8111-111111111111';
 const event=i=>'22222222-2222-4222-8222-'+String(i).padStart(12,'0');
 async function send(i,a='service'){return(await db.query('select public.ru_usage_event($1,$2,$3)r',[sid,event(i),a])).rows[0].r;}
 async function stats(){return(await db.query('select public.ru_usage_stats()r')).rows[0].r;}
 await db.exec('set role anon');await assert.rejects(db.query('select * from public.ru_usage_sessions'));await assert.rejects(db.query('insert into public.ru_usage_visits values($1,now(),99)',[sid]));await assert.rejects(send(0,'arbitrary-personal-text'));
 await send(0,'heartbeat');await send(1);await send(1);let s=await stats();assert.equal(s.total_sessions,1);assert.equal(s.today_sessions,1);assert.equal(s.hour_sessions,1);assert.equal(s.today_clicks,1);assert.equal(s.hour_clicks,1);assert.equal(s.active_sessions,1);assert(!('session_id'in s));assert.equal((await send(2)).accepted,false);
 // Simulate passage of click cooldown without touching the real server clock.
 for(let i=2;i<=120;i++){await db.exec("reset role;update public.ru_usage_sessions set last_click=now()-interval '1 second';set role anon");assert.equal((await send(i)).accepted,true);}
 await db.exec("reset role;update public.ru_usage_sessions set last_click=now()-interval '1 second';set role anon");assert.equal((await send(121)).reason,'RATE_LIMIT');assert.equal((await stats()).today_clicks,120);
 await db.exec("reset role;update public.ru_usage_sessions set last_seen=now()-interval '6 minutes';set role anon");assert.equal((await stats()).active_sessions,0);await send(999,'heartbeat');assert.equal((await stats()).active_sessions,1);
 await db.exec('reset role');const day=(await db.query("select date_trunc('day',now()at time zone 'Africa/Dar_es_Salaam')at time zone 'Africa/Dar_es_Salaam'd")).rows[0].d;
 await db.query("insert into public.ru_usage_visits values($1,$2::timestamptz-interval '1 hour',17)",[sid,day]);await db.exec('set role anon');assert.equal((await stats()).today_clicks,120);
 await db.exec('reset role');await db.exec(sql);await db.exec('set role authenticated');assert.equal((await stats()).total_sessions,1);await assert.rejects(db.query('select * from public.ru_usage_receipts'));assert.equal((await send(1)).duplicate,true);
 console.log('Public usage PostgreSQL passed: raw data denied, safe allowlist, idempotent retry, cooldown, per-session hourly cap, active heartbeat, Tanzania day bounds and repeat migration.');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
