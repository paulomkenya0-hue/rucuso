(function(){
 'use strict';
 const {$,el,rpc,date,auditAccess}=window.RucusoCommunity,{groups,error}=window.RucusoLoanChallenges;
 let cursor=null,snapshot=null,group='all',search='',loaded=0,version=0,loading=false,exporting=false,manualOpen=false;
 let batch='',currentBatch='',kind='new',batchOptions=[],marking=false,authorized=false,isSuper=false,batchVersion=0,refreshTimer=null;
 const status=t=>$('lc-admin-status').textContent=t;
 const selected=()=>batchOptions.find(b=>b.id===batch);
 const scope=()=>({p_batch:batch==='registry'?null:batch,p_kind:batch==='registry'?'all':kind});
 const kindName=k=>({new:'Usajili mpya',correction:'Marekebisho',all:'Zote',registry:'Rejista'})[k]||'Rekodi';
 function describe(){
  const b=selected(),registry=batch==='registry';
  $('lc-batch-summary').textContent=registry?'Rejista ya rekodi zote za sasa — hii si batch mpya ya kutuma.':b?`${b.label} · ${{open:'INAPOKEA',closed:'IMEFUNGWA',sent:'IMETUMWA',upcoming:'HAIJAFUNGULIWA'}[b.status]} · Usajili mpya ${b.new_count} · Marekebisho ${b.correction_count} · Kufunga: ${date(b.closes_at)}`:'';
  for(const k of ['new','correction','all']){const button=$('lc-kind-'+k);button.disabled=registry;button.textContent=kindName(k)+(b?' ('+(k==='new'?b.new_count:k==='correction'?b.correction_count:Number(b.new_count)+Number(b.correction_count))+')':'');button.setAttribute('aria-pressed',String(!registry&&kind===k));button.className='btn '+(!registry&&kind===k?'btn--primary':'btn--ghost');}
  $('lc-totals-label').textContent=registry?'Idadi za rejista yote, kabla ya utafutaji.':'Idadi za '+kindName(kind)+' katika batch hii, kabla ya utafutaji.';
  $('lc-export-group').textContent=registry?'Excel ya kundi — rejista':'Excel ya kundi · '+kindName(kind);
  $('lc-export-all').textContent=registry?'Excel ya rejista yote (si batch ya kutuma)':'Excel: makundi yote · '+kindName(kind);
  $('lc-mark-sent').disabled=marking||registry||!b||b.status!=='closed'||Number(b.new_count)+Number(b.correction_count)===0;
  $('lc-mark-sent').textContent=b?.status==='sent'?'Batch imetumwa':'Weka batch Imetumwa';
 }
 async function refreshBatches(){
  const ticket=++batchVersion,oldBatch=batch;const data=await rpc('loan_batches_list');if(ticket!==batchVersion)return false;if(!data?.current_batch_id||!Array.isArray(data.batches))throw new Error('BATCH_SETUP_REQUIRED');
  const previous=currentBatch;currentBatch=data.current_batch_id;batchOptions=data.batches;
  if(!batch||batch===previous&&previous!==currentBatch){batch=currentBatch;kind='new';}
  if(batch!=='registry'&&!selected())batch=currentBatch;
  $('lc-batch').replaceChildren();
  for(const b of batchOptions){const option=el('option',`${b.label} · ${{open:'Wazi',closed:'Imefungwa',sent:'Imetumwa',upcoming:'Inasubiri'}[b.status]}`);option.value=b.id;$('lc-batch').append(option);}
  const all=el('option','Rejista yote — si batch ya kutuma');all.value='registry';$('lc-batch').append(all);$('lc-batch').value=batch;describe();return oldBatch!==batch;
 }
 function card(r){
  const n=el('article',null,'study-card lc-entry');n.append(el('h2',r.full_name),el('p',`${r.index_number}\n${r.registration_number}\nSimu: ${r.phone}\nJinsia: ${r.gender||'Haijawekwa'}`),el('p',Object.values(groups).filter(g=>r[g.field]).map(g=>g.label).join('\n')||'Changamoto zote zimetatuliwa.'),el('p',`${kindName(r.entry_kind)} · Toleo ${r.edit_version||1} · ${r.reference} · Imesasishwa: ${date(r.updated_at)}`,'study-meta'));
  {
   const remove=el('button','FUTA MWANAFUNZI — rekodi ya sasa','btn btn--ghost lc-delete');remove.type='button';remove.addEventListener('click',async()=>{
    if(!window.confirm('Futa rekodi ya sasa ya '+r.full_name+' ('+r.registration_number+')? Kumbukumbu haitafungua rekodi tena. Nakala za batches zilizofungwa zitabaki kwenye historia.'))return;
    remove.disabled=true;try{await rpc('delete_loan_challenge',{p_id:r.id,p_reference:r.reference});await refreshBatches();await load(true);status('Rekodi ya sasa imefutwa. Historia ya batches zilizofungwa imehifadhiwa.');}catch(e){status(error(e));}finally{remove.disabled=false;}
   });n.append(remove);
  }
  return n;
 }
 async function counts(){const totals=await rpc('loan_batch_totals',scope());$('lc-counts').replaceChildren();for(const[key,label]of Object.entries({all:'Wote — watu tofauti',sims:'Allocation SIMS',tuition:'Disbursement Ada',boom:'Disbursement BOOM',transfer:'TRANSFER',continuing:'CONTINUOUS'})){const n=el('article',null,'notice');n.append(el('strong',`${label}: ${totals[key]}`));$('lc-counts').append(n);}}
 async function load(reset){
  if(loading&&!reset)return;const ticket=++version;loading=true;$('lc-more').disabled=true;
  if(reset){cursor=null;snapshot=null;loaded=0;group=$('lc-filter').value;search=$('lc-search').value.trim();$('lc-list').replaceChildren();}
  const selection=scope();
  try{const page=await rpc('search_loan_batch',{...selection,p_group:group,p_search:search,p_before:cursor?.created_at||null,p_before_id:cursor?.id||null,p_snapshot:snapshot});if(ticket!==version)return;snapshot=page.snapshot;page.rows.forEach(r=>$('lc-list').append(card(r)));loaded+=page.rows.length;cursor=page.rows.at(-1)||cursor;$('lc-loaded').textContent=`Rekodi ${loaded} kati ya ${page.total}.${search?' Utafutaji: '+search:''}`;$('lc-more').hidden=page.rows.length<200||loaded>=page.total;if(!loaded)$('lc-list').append(el('p','Hakuna mwanafunzi anayelingana na batch, aina, kundi au utafutaji huu.','notice'));await counts();}
  finally{if(ticket===version){loading=false;$('lc-more').disabled=false;}}
 }
 async function exportRows(key,query,selection){const rows=[];let before=null,snap=null;while(true){const page=await rpc('search_loan_batch',{...selection,p_group:key,p_search:query,p_before:before?.created_at||null,p_before_id:before?.id||null,p_snapshot:snap});snap=page.snapshot;rows.push(...page.rows);if(page.rows.length<200)break;before=page.rows.at(-1);}return rows;}
 async function download(all,registryAll=false){
  if(exporting)return;exporting=true;$('lc-export-all').disabled=$('lc-export-group').disabled=true;
  try{await auditAccess('export','loan_challenges','requested');if(await refreshBatches())await load(true);const key=all?'all':group,query=registryAll?'':search,selection=registryAll?{p_batch:null,p_kind:'all'}:scope(),b=registryAll?null:selected();status('Inaandaa Excel…');const rows=await exportRows(key,query,selection);await auditAccess('export','loan_challenges','prepared',rows.length);if(!rows.length){status('Hakuna taarifa katika chaguo hili.');return;}
   const names={all:'Wote',sims:'SIMS',tuition:'Ada',boom:'BOOM',transfer:'TRANSFER',continuing:'CONTINUOUS'},bytes=all?window.RucusoLoanChallengeExcel.all(rows):window.RucusoLoanChallengeExcel.workbook([{name:names[key],rows}]);
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=`rucuso-${b?new Date(b.opens_at).toISOString().slice(0,10)+'_'+new Date(b.closes_at).toISOString().slice(0,10):'REJISTA'}-${selection.p_kind}-${all?'Makundi-yote':names[key]}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   await auditAccess('export','loan_challenges','download_initiated',rows.length);
   status(`Excel ya ${b?b.label:'REJISTA'} · ${kindName(selection.p_kind)} imeandaliwa kwa rekodi ${rows.length}; pakua limeanza.${query?' Utafutaji: '+query+'.':''} Kupakua hakuweki alama ya Imetumwa moja kwa moja.`);
  }catch(e){auditAccess('export','loan_challenges','failed');status(error(e));}finally{exporting=false;$('lc-export-all').disabled=$('lc-export-group').disabled=false;}
 }
 $('lc-batch').addEventListener('change',()=>{batch=$('lc-batch').value;kind='new';describe();return load(true).catch(e=>status(error(e)));});
 for(const k of ['new','correction','all'])$('lc-kind-'+k).addEventListener('click',()=>{if(batch==='registry')return;kind=k;describe();return load(true).catch(e=>status(error(e)));});
 $('lc-mark-sent').addEventListener('click',async()=>{
  const b=selected();if(!b||b.status!=='closed'||marking)return;
  if(!window.confirm(`${b.label}: Usajili mpya ${b.new_count}, marekebisho ${b.correction_count}. Umeshapakua na kutuma taarifa zote zinazohitajika? Alama hii inahifadhi hali tu; haitumi faili kwa mtu.`))return;
  marking=true;describe();try{await rpc('mark_loan_batch_sent',{p_batch:b.id});await refreshBatches();await load(true);status('Batch imewekewa alama ya Imetumwa. Nakala yake inabaki kwenye historia.');}catch(e){status(error(e));}finally{marking=false;describe();}
 });
 $('lc-search-form').addEventListener('submit',e=>{e.preventDefault();return load(true).catch(e=>status(error(e)));});
 $('lc-search-clear').addEventListener('click',()=>{$('lc-search').value='';return load(true).catch(e=>status(error(e)));});
 $('lc-refresh').addEventListener('click',async()=>{try{await refreshBatches();await load(true);}catch(e){status(error(e));}});$('lc-filter').addEventListener('change',()=>load(true).catch(e=>status(error(e))));$('lc-more').addEventListener('click',()=>load(false).catch(e=>status(error(e))));$('lc-export-all').addEventListener('click',()=>download(true));$('lc-export-group').addEventListener('click',()=>download(false));
 $('lc-export-registry').addEventListener('click',()=>download(true,true));
 $('lc-toggle').addEventListener('click',async()=>{const b=$('lc-toggle');b.disabled=true;try{await rpc('configure_loan_challenges',{p_open:!manualOpen});await settings();status('Hali ya kupokea taarifa imebadilishwa. Ratiba ya wiki inaendelea kutumika.');}catch(e){status(error(e));}finally{b.disabled=false;}});
 async function settings(){const info=await rpc('loan_challenges_info');manualOpen=info?.manually_open??info?.is_open===true;$('lc-open-state').textContent=manualOpen?'Kupokea kumeruhusiwa kwa ratiba: Jumatatu 08:00–Ijumaa 17:00 (Tanzania).':'Kupokea kumesitishwa na super admin.';$('lc-toggle').textContent=manualOpen?'Sitisha kupokea taarifa':'Ruhusu kupokea kwa ratiba';$('lc-settings').hidden=false;}
 async function refreshWorkflow(){
  if(!authorized)return;
  try{await refreshBatches();await load(true);if(isSuper)await settings();}catch(e){status(error(e));}
  if(refreshTimer!==null)window.clearTimeout?.(refreshTimer);
  if(window.setTimeout)refreshTimer=window.setTimeout(refreshWorkflow,60000);
 }
 window.addEventListener?.('focus',refreshWorkflow);
 (async()=>{const session=await window.RucusoGuard.requireRole(['super_admin','leader'],{loginUrl:'/leader/login/'});if(!session)return;if(!await rpc('can_manage_loan_challenges')){status('Sehemu hii ni ya Waziri/Naibu wa Mikopo na super admin pekee.');return;}authorized=true;isSuper=session.profile.role==='super_admin';$('lc-inbox').hidden=false;status('Chagua batch na aina ya taarifa. Usajili mpya na marekebisho vinatenganishwa.');try{await refreshBatches();await load(true);}catch(e){status(error(e));}if(session.profile.role==='super_admin')try{await settings();}catch(e){status('Orodha haizuiliwi na mipangilio: '+error(e));}if(window.setTimeout)refreshTimer=window.setTimeout(refreshWorkflow,60000);})().catch(e=>status(error(e)));
})();
