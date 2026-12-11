/* Aggregate homepage usage only. No names, IDs, form values or full URLs sent. */
(function(){
 'use strict';
 if(window.RucusoUsageStarted)return;window.RucusoUsageStarted=true;
 const panel=document.getElementById('ru-usage');if(!panel)return;
 const cfg=window.RUCUSO_CONFIG||{},storeKey='rucuso-usage-v1';
 let state,flushing=false,polling=false,online=false,lastAccepted=0;
 const uuid=()=>crypto.randomUUID();
 try{state=JSON.parse(sessionStorage.getItem(storeKey)||'null');}catch(_){}
 const now=Date.now();
 if(!state||!state.id||now-state.last>1800000)state={id:uuid(),last:now,queue:[],local:{day:'',hour:'',today:0,hourly:0}};
 if(!Array.isArray(state.queue))state.queue=[];
 function save(){try{sessionStorage.setItem(storeKey,JSON.stringify(state));}catch(_){}}
 function localBounds(){const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date());const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const key=k=>parts.find(x=>x.type===k).value;return{day:key('year')+'-'+key('month')+'-'+key('day'),hour:d};}
 function normalize(){const b=localBounds();if(state.local.day!==b.day){state.local.day=b.day;state.local.today=0;}if(state.local.hour!==b.hour){state.local.hour=b.hour;state.local.hourly=0;}}
 function set(id,v){document.getElementById(id).textContent=v==null?'—':Number(v).toLocaleString('sw-TZ');}
 function fallback(){online=false;normalize();for(const id of ['ru-total','ru-active','ru-today','ru-hour'])set(id,null);set('ru-clicks-today',state.local.today);set('ru-clicks-hour',state.local.hourly);document.getElementById('ru-usage-state').textContent='Haijaunganishwa: mibofyo inayoonekana ni ya session hii pekee. Takwimu za jumla hazipatikani.';}
 async function rpc(name,args){
  if(!cfg.SUPABASE_URL||!cfg.SUPABASE_ANON_KEY)throw new Error('NO_BACKEND');
  const response=await fetch(cfg.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+cfg.SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify(args||{}),keepalive:true,signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('USAGE_UNAVAILABLE');return response.json();
 }
 async function refresh(){
  if(polling||document.hidden)return;polling=true;
  try{const s=await rpc('ru_usage_stats');if(!s||s.total_sessions==null)throw new Error('INVALID_STATS');online=true;
   for(const[id,key]of [['ru-total','total_sessions'],['ru-active','active_sessions'],['ru-today','today_sessions'],['ru-hour','hour_sessions'],['ru-clicks-today','today_clicks'],['ru-clicks-hour','hour_clicks']])set(id,s[key]);
   document.getElementById('ru-usage-state').textContent='Imesawazishwa · '+new Intl.DateTimeFormat('sw-TZ',{timeZone:'Africa/Dar_es_Salaam',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(s.server_now))+' · Saa za Tanzania';
  }catch(_){fallback();}finally{polling=false;}
 }
 async function flush(){
  if(flushing||!state.queue.length)return;flushing=true;
  try{while(state.queue.length){const item=state.queue[0];const result=await rpc('ru_usage_event',{p_session:item.session,p_event:item.id,p_action:item.action});state.queue.shift();save();if(result?.accepted===false)break;}await refresh();}catch(_){fallback();}finally{flushing=false;}
 }
 function session(){const t=Date.now();if(t-state.last>1800000){state.id=uuid();}state.last=t;save();return state.id;}
 function enqueue(action){const sid=session();state.queue.push({session:sid,id:uuid(),action});state.queue=state.queue.slice(-100);save();void flush();}
 function heartbeat(){if(document.hidden)return;const sid=session();void rpc('ru_usage_event',{p_session:sid,p_event:uuid(),p_action:'heartbeat'}).then(()=>{void flush();void refresh();}).catch(fallback);}
 document.addEventListener('click',event=>{
  const target=event.target.closest('[data-ru-action],.home-service,.servicecard,.leadercard,.parlcard,.linkcard,#aiFab');if(!target||!event.isTrusted||document.hidden)return;
  const t=Date.now();if(t-lastAccepted<600)return;lastAccepted=t;
  const action=target.dataset.ruAction||(target.matches('.leadercard')?'leader':target.matches('.parlcard')?'parliament':target.id==='aiFab'?'ai':target.matches('.linkcard')?'link':'service');
  normalize();state.local.today++;state.local.hourly++;save();if(!online)fallback();enqueue(action);
 },{capture:true});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)heartbeat();});
 window.addEventListener('online',()=>{heartbeat();});
 fallback();heartbeat();setInterval(()=>{void refresh();},15000);setInterval(heartbeat,60000);
})();
