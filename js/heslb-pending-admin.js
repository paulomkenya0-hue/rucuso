// Administrator dashboard for the temporary HESLB pending-disbursement intake.
//
// The real boundary is server-side: every RPC below re-checks
// can_manage_heslb_pending_disbursement() (an alias for is_heslb_manager()), and
// the tables themselves have no policies and no grants, so a browser that skips
// this file entirely still reads nothing. This file decides only what is shown.
(function(){
 'use strict';
 const{$,el,rpc,date,auditAccess}=window.RucusoCommunity,{error}=window.RucusoHeslbPending;
 let before=null,snapshot=null,search='',loaded=0,loading=false,version=0,exporting=false,open=false;
 function status(t,bad=false){$('hpd-status').textContent=t;$('hpd-status').className=bad?'ts-error':'';}
 function card(r){
  const n=el('article',null,'study-card ts-entry');
  n.append(el('h2',r.full_name),el('p',`${r.registration_number}\n${r.form_four_index}\nJinsia: ${r.gender}\nKumbukumbu: ${r.reference}\nImepokelewa: ${date(r.created_at)}`));
  return n;
 }
 async function load(reset){
  if(loading&&!reset)return;const ticket=++version;loading=true;$('hpd-more').disabled=true;
  if(reset){before=null;snapshot=null;loaded=0;search=$('hpd-search').value.trim();$('hpd-list').replaceChildren();}
  try{
   const page=await rpc('list_heslb_pending_disbursement',{p_search:search,p_before:before?.created_at||null,p_before_id:before?.id||null,p_snapshot:snapshot});
   if(ticket!==version)return;
   snapshot=page.snapshot;page.rows.forEach(r=>$('hpd-list').append(card(r)));loaded+=page.rows.length;before=page.rows.at(-1)||before;
   $('hpd-loaded').textContent=`Wasajili ${loaded} kati ya ${page.total}. Excel hupakua orodha yote bila search.`;
   $('hpd-more').hidden=page.rows.length<200||loaded>=page.total;
   if(!loaded)$('hpd-list').append(el('p','Hakuna rekodi zinazolingana na utafutaji huu.'));
  }finally{if(ticket===version){loading=false;$('hpd-more').disabled=false;}}
 }
 async function all(){
  const rows=[];let cursor=null,cutoff=null;
  while(true){
   const page=await rpc('list_heslb_pending_disbursement',{p_search:'',p_before:cursor?.created_at||null,p_before_id:cursor?.id||null,p_snapshot:cutoff});
   cutoff=page.snapshot;rows.push(...page.rows);
   if(page.rows.length<200)break;
   cursor=page.rows.at(-1);
  }
  return rows;
 }
 // Duplicate warnings: same full name submitted twice (a retyped registration
 // number is the realistic case — unique constraints block identical numbers).
 async function duplicates(){
  const groups=await rpc('heslb_pending_disbursement_duplicates');
  const box=$('hpd-duplicates');box.replaceChildren();
  if(!groups.length){box.hidden=true;return;}
  box.hidden=false;
  box.append(el('p',`Onyo: kuna majina yanayojirudia kwenye orodha — makundi ${groups.length}. Angalia kila kundi; usirudie rekodi bila kurekebisha.`));
  const list=el('ul');
  for(const g of groups)list.append(el('li',`${g.value} — majina ${g.n} (${(g.refs||[]).join(', ')})`));
  box.append(list);
 }
 async function download(){
  if(exporting)return;exporting=true;$('hpd-excel').disabled=true;
  try{
   await auditAccess('export','heslb_pending_disbursement','requested');
   status('Inaandaa orodha yote…');
   const rows=await all();
   await auditAccess('export','heslb_pending_disbursement','prepared',rows.length);
   if(!rows.length){status('Hakuna rekodi za kupakua.');return;}
   const bytes=window.RucusoHeslbPendingExcel.workbook([{name:'HESLB Pending Disbursement',rows}]);
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const a=document.createElement('a');a.href=url;
   a.download='rucuso-heslb-pending-disbursement-'+new Date().toISOString().slice(0,10)+'.xlsx';
   a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   await auditAccess('export','heslb_pending_disbursement','download_initiated',rows.length);
   status(`Excel imeandaliwa kwa wasajili ${rows.length}; faili lina taarifa binafsi, lishiriki na wahusika wa ufuatiliaji pekee.`);
  }catch(e){auditAccess('export','heslb_pending_disbursement','failed');status(error(e),true);}
  finally{exporting=false;$('hpd-excel').disabled=false;}
 }
 async function settings(){
  const info=await rpc('heslb_pending_disbursement_info');
  open=info?.is_open===true;
  $('hpd-open-state').textContent=open?'Fomu iko wazi na inapokea taarifa mpya.':'Fomu imefungwa; hakuna taarifa mpya zinazopokelewa. Rekodi zilizopo zimehifadhiwa.';
  $('hpd-toggle').textContent=open?'Funga usajili':'Fungua usajili';
  $('hpd-settings').hidden=false;
 }
 $('hpd-search-form').addEventListener('submit',e=>{e.preventDefault();void load(true).catch(e=>status(error(e),true));});
 $('hpd-clear').addEventListener('click',()=>{$('hpd-search').value='';void load(true).catch(e=>status(error(e),true));});
 $('hpd-refresh').addEventListener('click',()=>{void load(true).catch(e=>status(error(e),true));void duplicates().catch(()=>{});});
 $('hpd-more').addEventListener('click',()=>{void load(false).catch(e=>status(error(e),true));});
 $('hpd-excel').addEventListener('click',()=>download());
 $('hpd-toggle').addEventListener('click',async()=>{const b=$('hpd-toggle');b.disabled=true;try{await rpc('configure_heslb_pending_disbursement',{p_open:!open});await settings();status('Hali ya fomu imehifadhiwa.');}catch(e){status(error(e),true);}finally{b.disabled=false;}});
 (async()=>{
  const session=await window.RucusoGuard.requireRole(['super_admin','admin','leader'],{loginUrl:'/admin/login/'});
  if(!session)return;
  if(!await rpc('can_manage_heslb_pending_disbursement')){status(error('NOT_AUTHORIZED'),true);return;}
  $('hpd-inbox').hidden=false;
  await load(true);
  await duplicates();
  status('Rekodi hizi ni taarifa walizowasilisha wanafunzi wenyewe; hazithibitishi malipo ya HESLB wala uhamishaji wa mkopo.');
  if(session.profile.role==='super_admin')await settings();
 })().catch(e=>status(error(e),true));
})();
