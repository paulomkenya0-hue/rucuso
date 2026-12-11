/* SIMULATED decorative visitor display, explicitly requested by site owner.
 * This never reads/writes Supabase analytics. Values are NOT measured traffic.
 * Fixed epoch + deterministic day totals make refresh stable across browsers.
 */
(function(root){
 'use strict';
 const DAY=86400000,OFFSET=10800000;
 const START=Date.UTC(2026,11,11); // Tanzania calendar date, represented in UTC.
 const BASE_MONTH=1000,BASE_TOTAL=10000;
 function daily(day){return day===0?50:50+((day*37)%41);}
 function numbers(timestamp){
  const local=new Date(timestamp+OFFSET);
  const midnight=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
  const days=Math.max(0,Math.floor((midnight-START)/DAY));
  const fraction=Math.max(0,Math.min(1,(timestamp+OFFSET-midnight)/DAY));
  const today=Math.floor(daily(days)*fraction);
  const monthStart=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1);
  let total=BASE_TOTAL+today,month=monthStart<=START?BASE_MONTH+today:today;
  for(let d=0;d<days;d++){const n=daily(d);total+=n;if(START+d*DAY>=monthStart)month+=n;}
  const slot=Math.floor(timestamp/300000);
  const online=2+((slot*13)%7+7)%7;
  return{online,today,month,total};
 }
 root.RucusoVisitorDisplay={numbers};
 if(!root.document)return;
 function draw(){
  const values=numbers(Date.now());
  for(const key of Object.keys(values)){const node=root.document.getElementById('rv-'+key);if(node)node.textContent=values[key].toLocaleString('en-US');}
 }
 draw();root.setInterval(()=>{if(!root.document.hidden)draw();},30000);
 root.document.addEventListener('visibilitychange',draw);
})(typeof window==='undefined'?globalThis:window);
