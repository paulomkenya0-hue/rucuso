/* RUCUSO V2 Phase 3. Read-only analytics; existing announcement form owns writes. */
(function (root) {
  'use strict';
  const fmt = new Intl.NumberFormat('en-TZ');
  const states = ['accepted','unknown','rejected','submitting','other'];
  function summarize(rows) {
    if (!Array.isArray(rows)) throw new Error('INVALID_HISTORY');
    const counts = Object.fromEntries(states.map(s=>[s,0]));
    const seen = new Set();
    for (const row of rows) {
      if (!row || typeof row.recipient_hash !== 'string' || !/^[a-f0-9]{64}$/i.test(row.recipient_hash)) throw new Error('INVALID_HISTORY');
      if (seen.has(row.recipient_hash)) throw new Error('DUPLICATE_HISTORY');
      seen.add(row.recipient_hash);
      counts[states.includes(row.state)?row.state:'other']++;
    }
    return counts;
  }
  function legacySummary(rows) {
    if (!Array.isArray(rows)) throw new Error('INVALID_HISTORY');
    const total={batches:rows.length,accepted:0,delivered:0,failed:0,pending:0};
    for(const row of rows) for(const key of ['accepted','delivered','failed','pending']) {
      if (!Number.isSafeInteger(row[key]) || row[key]<0) throw new Error('INVALID_HISTORY');
      total[key]+=row[key];
    }
    return total;
  }
  function eatDate(now=new Date()) {
    const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
    const get=t=>p.find(x=>x.type===t).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }
  function schedule(publish,expiry,status,today=eatDate()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(publish)|| (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) || (expiry&&expiry<publish)) return 'Tarehe si sahihi';
    if(status==='draft')return 'Rasimu';
    if(status!=='published')return 'Hali si sahihi';
    if(expiry && expiry<today)return 'Imeisha';
    return publish>today?'Imepangwa':'Inaonekana';
  }
  function csv(rows) {
    return rows.map(row=>row.map(value=>{
      let s=String(value??''); if (/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    }).join(',')).join('\r\n')+'\r\n';
  }
  function deliveryStatus(value) {
    const s=String(value||'').toUpperCase();
    if(s==='DELIVERED')return 'delivered';
    if(['FAILED','REJECTED'].includes(s))return 'failed';
    if(['QUEUED','SENT','PENDING','ACCEPTED','SUBMITTED'].includes(s))return 'pending';
    return 'unknown';
  }
  if(typeof module==='object'&&module.exports){module.exports={summarize,legacySummary,eatDate,schedule,csv,deliveryStatus};return;}
  const doc=root.document, $=id=>doc.getElementById(id);
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,fn)=>{const b=el('button',text,'ru3-btn');b.type='button';b.addEventListener('click',fn);return b;};
  function section(title,detail){const s=el('section',null,'ru3-panel');s.append(el('h2',title),el('p',detail,'ru3-muted'));return s;}
  function download(rows,name){const u=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=u;a.download=name;doc.body.append(a);a.click();a.remove();root.setTimeout(()=>URL.revokeObjectURL(u),1000);}
  function cards(host,items){host.replaceChildren();for(const [label,value] of items){const c=el('div',null,'ru3-tile');c.append(el('span',label),el('strong',typeof value==='number'?fmt.format(value):value));host.append(c);}}
  function grid(){return el('div',null,'ru3-grid');}
  function statusNode(){const p=el('p',null,'ru3-muted');p.setAttribute('role','status');p.setAttribute('aria-live','polite');return p;}
  function dashboard(){
    const host=$('body'),head=host?.querySelector('.pagehead');if(!head)return;
    const p=section('Takwimu na ripoti','Muhtasari wa takwimu zinazopatikana kwenye dashibodi hii. Hakuna taarifa binafsi kwenye export.');
    const g=grid();const info=statusNode();
    const keys=[['Wanafunzi','s_students'],['Viongozi','s_leaders'],['Wizara','s_ministries'],['Maoni','s_feedback'],['Malalamiko','s_complaints'],['Yanayosubiri','s_pending'],['Yaliyotatuliwa','s_resolved'],['Matangazo hai','c_live'],['HESLB jumla','heslbTotal']];
    function values(){return keys.map(([l,id])=>{const n=$(id);return [l,n&&!n.closest('.hidden,[hidden]')?n.textContent.trim():'—'];});}
    function update(){cards(g,values());info.textContent='Takwimu zenye — hazijapatikana au huna ruhusa.';}
    p.append(g,info,btn('Pakua muhtasari CSV',()=>download([['metric','value'],...values()],`rucuso-dashboard-${eatDate()}.csv`)));head.after(p);update();
    let timer;const obs=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(update,100);});
    for(const [,id] of keys){const n=$(id);if(n)obs.observe(n,{childList:true,characterData:true,subtree:true});}
    obs.observe(host,{attributes:true,attributeFilter:['class','hidden']});
    if($('heslbModule'))obs.observe($('heslbModule'),{attributes:true,attributeFilter:['class','hidden']});
  }
  function sms(){
    const host=$('body'),head=host?.querySelector('.pagehead');if(!head||!root.RucusoAPI?.smsConsole)return;
    const p=section('SMS Analytics','Ripoti za actor aliyeingia. Accepted si delivered. Kampeni binafsi na batches za zamani zimewekwa tofauti ili kuepuka kuhesabu SMS mara mbili.');
    const g=grid(),legacy=grid(),delivery=grid(),info=statusNode(),result=statusNode();let snapshot=null,working=false,checked=null;
    const refresh=btn('Pakia takwimu',load),verify=btn('Hakiki delivery (hadi 20)',check),exportBtn=btn('Pakua ripoti CSV',save);verify.disabled=exportBtn.disabled=true;
    const actions=el('div',null,'ru3-actions');actions.append(refresh,verify,exportBtn);
    p.append(actions,info,el('h3','Kampeni binafsi: historia ya maombi'),g,el('h3','Delivery iliyohakikiwa kwenye kundi la majaribio'),delivery,result,el('h3','Historia ya batches (hadi 50)'),legacy);head.after(p);
    const labels={accepted:'Imepokelewa',unknown:'Haijulikani',rejected:'Imekataliwa',submitting:'Inatuma',other:'Nyingine'};
    function busy(b){working=b;refresh.disabled=b;verify.disabled=b||!snapshot||!snapshot.rows.some(r=>r.state==='accepted'&&r.provider_id);exportBtn.disabled=b||!snapshot;}
    function reset(){snapshot=null;checked=null;g.replaceChildren();legacy.replaceChildren();delivery.replaceChildren();result.textContent='';}
    async function load(){if(working)return;reset();busy(true);info.textContent='Inapakia historia…';try{
      const [fee,old]=await Promise.all([root.RucusoAPI.smsConsole({action:'fee_history'}),root.RucusoAPI.smsConsole({action:'history'})]);
      const counts=summarize(fee.rows),batch=legacySummary(old.rows);snapshot={rows:fee.rows,counts,batch,at:new Date().toISOString()};
      cards(g,states.map(s=>[labels[s],counts[s]]));cards(legacy,Object.entries(batch));info.textContent='Historia imepakiwa. Hakuna SMS iliyotumwa.';
    }catch{reset();info.textContent='Imeshindikana kupakia historia. Hakiki session na internet kisha jaribu tena.';}finally{busy(false);}}
    async function check(){if(working||!snapshot)return;busy(true);checked=null;delivery.replaceChildren();const rows=snapshot.rows.filter(r=>r.state==='accepted'&&r.provider_id).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,20);
      const counts={delivered:0,failed:0,pending:0,unknown:0,unavailable:0};let attempted=0;
      try{for(const row of rows){if(!p.isConnected)break;attempted++;result.textContent=`Inahakiki ${attempted}/${rows.length}…`;try{const v=await root.RucusoAPI.smsConsole({action:'fee_status',hash:row.recipient_hash});counts[deliveryStatus(v.status)]++;}catch{counts.unavailable++;break;}if(attempted<rows.length)await new Promise(r=>setTimeout(r,650));}
      checked={attempted,planned:rows.length,...counts};cards(delivery,Object.entries(counts));result.textContent=`Imejaribu ${attempted}/${rows.length} (hadi 20 za karibuni); si delivery rate ya kampeni nzima.`;
      }finally{busy(false);}}
    function save(){if(!snapshot||working)return;const rows=[['scope','metric','value'],['snapshot','timestamp',snapshot.at],...Object.entries(snapshot.counts).map(([k,v])=>['fee_submission',k,v]),...Object.entries(snapshot.batch).map(([k,v])=>['legacy_latest_50',k,v])];if(checked)rows.push(...Object.entries(checked).map(([k,v])=>['fee_delivery_sample',k,v]));download(rows,`rucuso-sms-analytics-${eatDate()}.csv`);}
  }
  async function announcements(){
    const add=$('addBtn'),form=$('announcementForm');if(!add||!form||!root.RucusoAPI?.currentSession)return;
    // This is only a convenience UI gate; the existing save RPC enforces permissions.
    try{const session=await root.RucusoAPI.currentSession();if(!session?.profile?.active||session.profile.must_change_password||!root.RucusoGuard?.hasPermission(session.profile,'manage_announcements'))return;}catch{return;}
    const ids=['announcementTitle','announcementDescription','publishDate','expiryDate','announcementStatus','announcementAudience'];if(ids.some(id=>!$(id)))return;
    const p=section('Ratiba na preview','Hakiki tangazo kabla ya kubonyeza Save. Audience ni lebo ya maudhui, si ulinzi wa taarifa binafsi.');
    const preview=el('div',null,'ru3-preview');const title=el('h3'),body=el('p'),meta=statusNode();preview.append(title,body,meta);p.append(preview);form.prepend(p);
    function update(){title.textContent=$('announcementTitle').value||'Kichwa cha tangazo';body.textContent=$('announcementDescription').value||'Maudhui yataonekana hapa.';meta.textContent=`${schedule($('publishDate').value,$('expiryDate').value,$('announcementStatus').value)} · ${$('announcementAudience').value} · ${$('publishDate').value||'—'} hadi ${$('expiryDate').value||'bila kikomo'} (tarehe ya mwisho inajumuishwa)`;}
    form.addEventListener('input',update);form.addEventListener('change',update);const modal=$('announcementModal');if(modal)new MutationObserver(update).observe(modal,{attributes:true,attributeFilter:['class']});update();
    const preset=btn('Rasimu: ADA na BIMA',()=>{if(add.disabled)return;if(eatDate()>='2027-01-05'){note.textContent='Tarehe ya tangazo imepita. Tumia Add kuandaa tangazo jipya.';return;}add.click();if(!modal?.classList.contains('show'))return;$('announcementTitle').value='Lipa ADA na BIMA kwa wakati';$('announcementDescription').value='Rais wa Serikali ya Wanafunzi RUCUSO anakukumbusha kulipa ADA na BIMA kabla ya 05/01/2027 ili kuepuka PENALTY. Hakikisha umekamilisha usajili wa SIMS. Kuhusu ada iliyorudi HESLB, mtajulishwa rasmi.';$('announcementCategory').value='Academic';$('announcementAudience').value='All Students';$('publishDate').value='2027-01-02';$('expiryDate').value='2027-01-04';$('announcementStatus').value='draft';$('announcementFeatured').checked=true;update();});
    const note=statusNode();note.textContent='Phase 1 tayari ina tangazo hili. Rasimu hii haitachapishwa bila idhini yako; epuka tangazo kujirudia.';const wrap=el('div',null,'ru3-actions');wrap.append(preset,note);add.parentElement.after(wrap);
  }
  function pwa(){
    const host=$('homeview');if(!host)return;
    const p=section('RUCUSO kwenye simu','Ongeza portal kwenye home screen. Huduma na taarifa zinahitaji internet.');
    let event=null;const message=statusNode();message.textContent='Android/Chrome: fungua menu → Install app au Add to Home screen. iPhone/Safari: Share → Add to Home Screen.';
    const b=btn('Install RUCUSO',async()=>{if(!event)return;const e=event;event=null;b.hidden=true;try{await e.prompt();await e.userChoice;}catch{message.textContent='Tumia menu ya browser ku-install.';}});b.hidden=true;p.append(b,message);host.append(p);
    if(root.matchMedia('(display-mode: standalone)').matches||root.navigator.standalone){p.hidden=true;return;}
    root.addEventListener('beforeinstallprompt',e=>{e.preventDefault();event=e;b.hidden=false;});root.addEventListener('appinstalled',()=>{p.hidden=true;});
    if('serviceWorker' in root.navigator&&root.isSecureContext)root.navigator.serviceWorker.register('/rucuso-pwa-sw.js',{scope:'/'}).catch(()=>{message.textContent='Install ya PWA haijapatikana; unaweza kutumia portal kawaida.';});
  }
  function init(){const path=root.location.pathname;if(/^\/admin\/dashboard\/(?:index\.html)?$/.test(path))dashboard();else if(/^\/admin\/sms\/(?:index\.html)?$/.test(path))sms();else if(/^\/admin\/announcements\/(?:index\.html)?$/.test(path))announcements();else if(path==='/'||path==='/index.html')pwa();}
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(typeof window==='object'?window:globalThis);
