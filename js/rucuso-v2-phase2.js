/* Phase 2: presentation only. Existing form handlers own validation and writes. */
(function(root){
 'use strict';
 const services = [
  ['/heslb/','Wanufaika wa HESLB','Sajili taarifa za wanufaika'],
  ['/tuition-signing/','Kusaini ada','Jisajili kwa ukumbusho'],
  ['/heslb-pending-disbursement/','Disbursement HESLB','Taarifa za malipo yanayosubiri'],
  ['/loan-challenges/','Changamoto za mkopo','Wasilisha changamoto'],
  ['/loan-pending/','Mkopo unaosubiri','Huduma ya mikopo'],
  ['/loan-review/','Mapitio ya mkopo','Wasilisha taarifa za mkopo'],
  ['/education/','Elimu','Maoni na malalamiko'],
  ['/community/','Jumuiya','Maoni na ufuatiliaji'],
  ['/study/','Study Hub','Nyenzo za masomo'],
  ['/sports/','Michezo','Huduma za michezo']
 ];
 const formIds = new Set(['hbr-form','ts-form','hpd-form','lc-form','lc-reopen','loan-form','uf-form','education-form','education-track','security-form','first-year-form','tracking-form','sports-form','study-submit']);
 function statusKind(value){
  const s=String(value||'').trim().toLowerCase();
  if(/^(inapakia|inaangalia|inahifadhi|inawasilisha|inatuma|inatafuta|inasajili|inakuelekeza)\b/.test(s)) return 'loading';
  if(/^(taarifa zako zimehifadhiwa|kumbukumbu imenakiliwa|taarifa zako zimepokelewa)\b/.test(s)) return 'success';
  return 'neutral';
 }
 function normalizedPath(s){return String(s).replace(/index\.html$/,'').replace(/\/?$/,'/');}
 if(typeof module==='object'&&module.exports){module.exports={statusKind,normalizedPath,services};return;}
 const doc=root.document;
 const el=(tag,cls,text)=>{const x=doc.createElement(tag); if(cls)x.className=cls;if(text)x.textContent=text;return x;};
 function visible(c){return !c.disabled && c.type!=='hidden' && !c.closest('[hidden],.hidden') && c.getClientRects().length>0 && root.getComputedStyle(c).visibility!=='hidden';}
 // Count distinct required controls; radio buttons sharing a name are one requirement.
 function completion(form){
  const controls=Array.from(form.elements).filter(c=>c.required&&visible(c));
  const seen=new Set();let total=0,done=0;
  for(const c of controls){
   if(c.type==='radio'&&c.name){if(seen.has(c.name))continue;seen.add(c.name);total++;if(controls.some(x=>x.type==='radio'&&x.name===c.name&&x.checked))done++;}
   else {total++;if(c.type==='checkbox'?c.checked:c.type==='file'?c.files.length>0:Boolean(String(c.value||'').trim()))done++;}
  }
  return {total,done};
 }
 function enhanceForm(form){
  if(form.dataset.ruPhase2Form)return;
  form.dataset.ruPhase2Form='true';
  const panel=el('div','ru2-form-progress');
  const top=el('div','ru2-progress-heading');const title=el('strong','','Maendeleo ya kujaza fomu');const label=el('span');top.append(title,label);
  const bar=el('progress');bar.max=1;bar.value=0;bar.setAttribute('aria-label','Sehemu za lazima zilizojazwa');
  panel.append(top,bar,el('p','ru2-progress-help','Idadi ya sehemu za lazima zilizojazwa. Kujaza zote hakuthibitishi kuwa taarifa ni sahihi.'));
  form.prepend(panel);
  function update(){
   const {total,done}=completion(form);panel.hidden=total===0;bar.max=total||1;bar.value=done;label.textContent=`${done} / ${total}`;
  }
  let scheduled=false;const schedule=()=>{if(scheduled)return;scheduled=true;root.requestAnimationFrame(()=>{scheduled=false;update();});};
  form.addEventListener('input',schedule);form.addEventListener('change',schedule);form.addEventListener('reset',schedule);root.addEventListener('pageshow',schedule);
  new MutationObserver(schedule).observe(form,{subtree:true,attributes:true,attributeFilter:['hidden','disabled','required','style']});
  // Never disable, submit, retry, change values or replace button text. Only reflect app-owned busy state.
  const buttons=Array.from(form.querySelectorAll('button[type=submit],button:not([type]),input[type=submit]'));
  let attempted=false;
  form.addEventListener('submit',()=>{attempted=true;root.requestAnimationFrame(syncBusy);},true);
  function syncBusy(){const busy=attempted&&!form.hidden&&buttons.some(b=>b.disabled);for(const b of buttons)b.classList.toggle('ru2-submitting',busy&&b.disabled);if(busy)form.setAttribute('aria-busy','true');else if(form.getAttribute('aria-busy')==='true')form.removeAttribute('aria-busy');if(!busy)attempted=false;}
  const observer=new MutationObserver(syncBusy);for(const b of buttons)observer.observe(b,{attributes:true,attributeFilter:['disabled']});observer.observe(form,{attributes:true,attributeFilter:['hidden']});
  update();
 }
 function serviceMenu(){
  const header=doc.querySelector('main .study-header');if(!header||doc.querySelector('.ru2-service-nav'))return;
  const nav=el('nav','ru2-service-nav');nav.setAttribute('aria-label','Huduma za wanafunzi');
  const home=el('a','ru2-home-link','Nyumbani');home.href='/';const current=normalizedPath(root.location.pathname);const active=services.find(([url])=>url===current);const crumb=el('span','ru2-current',active?active[1]:'Huduma');crumb.setAttribute('aria-current','page');
  const menu=el('details','ru2-service-menu');const summary=el('summary','','Huduma zote');const list=el('div','ru2-service-list');
  for(const [url,name,desc] of services){const a=el('a');a.href=url;a.append(el('strong','',name),el('small','',desc));if(url===current)a.setAttribute('aria-current','page');list.append(a);}
  menu.append(summary,list);nav.append(home,el('span','ru2-separator','/'),crumb,menu);header.after(nav);
  doc.addEventListener('click',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false;});
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.open){menu.open=false;summary.focus();}});
 }
 function statusPanels(){
  for(const p of doc.querySelectorAll('p[role=status],p[role=alert],div[role=status],div[role=alert]')){
   // Do not decorate rich result containers or live chat feeds.
   if(p.tagName!=='P'&& !/^(education-receipt|education-track-result|sports-result|study-form-status)$/.test(p.id))continue;
   if(/chat/.test(p.id))continue;
   const update=()=>{const rich=Boolean(p.querySelector('form,table,button,a,ul,ol,article,section'));const value=p.textContent.trim();p.classList.toggle('ru2-status',!rich&&Boolean(value));p.dataset.ru2Kind=rich?'neutral':statusKind(value);};
   new MutationObserver(update).observe(p,{childList:true,characterData:true,subtree:true});
   update();
  }
 }
 function init(){
  if(doc.body.classList.contains('ru-phase2-service')){
   serviceMenu();for(const f of doc.forms)if(formIds.has(f.id))enhanceForm(f);statusPanels();
   const host=doc.querySelector('main .study-header');if(host){const offline=el('p','ru2-offline','Hakuna muunganisho wa intaneti. Hakiki muunganisho kabla ya kuwasilisha taarifa.');offline.setAttribute('role','status');host.after(offline);const refresh=()=>{offline.hidden=root.navigator.onLine!==false;};root.addEventListener('online',refresh);root.addEventListener('offline',refresh);refresh();}
  }
  if(doc.body.classList.contains('ru-phase2-admin')){
   for(const t of doc.querySelectorAll('main table')){const parent=t.parentElement;if(parent&&parent.tagName==='DIV'&&parent.children.length===1){parent.classList.add('ru2-table-scroll');if(!parent.hasAttribute('tabindex'))parent.tabIndex=0;if(!parent.hasAttribute('role'))parent.setAttribute('role','region');if(!parent.hasAttribute('aria-label')&&!parent.hasAttribute('aria-labelledby'))parent.setAttribute('aria-label','Jedwali la taarifa; sogeza kushoto au kulia');}}
  }
 }
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(typeof window==='object'?window:globalThis);
