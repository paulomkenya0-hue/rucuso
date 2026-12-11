(function(){
 'use strict';
 const {$,el,rpc,date}=window.RucusoCommunity,{groups,normalize,validate,error}=window.RucusoLoanChallenges;
 const form=$('lc-form'),f=form.elements;let open=false,receipt=null,completed=false,saving=false;
 const status=(t,isError=false)=>{
 for(const id of ['lc-status','lc-submit-status','lc-reopen-status']){
  const n=$(id);if(!n)continue;
  n.textContent=t;
  n.setAttribute('data-state',isError?'error':'normal');
  n.setAttribute('role',isError?'alert':'status');
  n.setAttribute('aria-live',isError?'assertive':'polite');
 }
};function submitError(t){status(t,true);(form.hidden?$('lc-reopen-status'):$('lc-submit-status')).scrollIntoView?.({behavior:'smooth',block:'center'});}
 const checks={index_number:{test:/^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$/,message:'Index Number si sahihi. Tumia S5230.0178.2021 au P5230.0178.2021; usiandike S/P.'},registration_number:{test:/^RU\/[A-Z0-9-]+\/[0-9]{4}\/[0-9]{1,8}$/,message:'Registration Number si sahihi. Tumia mfano RU/BAFIT/2024/007.'},phone:{test:/^0[67][0-9]{8}$/,message:'Namba ya simu iwe tarakimu 10 zinazoanza 06 au 07.'}};
 function fieldError(key,message){const node=$('lc-'+key+'-error');node.textContent=message;node.hidden=!message;f[key].setAttribute('aria-invalid',message?'true':'false');}
 function checkField(key){const rule=checks[key],value=f[key].value.replace(/\s+/g,'').toUpperCase();const message=rule.test.test(value)?'':rule.message;fieldError(key,message);return !message;}
 for(const key of Object.keys(checks)){f[key].addEventListener('blur',()=>checkField(key));f[key].addEventListener('input',()=>{if(!$('lc-'+key+'-error').hidden)checkField(key);});}
 function clearErrors(){for(const key of Object.keys(checks))fieldError(key,'');}

 function showReceipt(editing,saved){
  const photo=el('img');photo.src='/assets/paulo-mikopo.webp?v=popup-20261210';photo.alt='Paulo Mahende Gaitirya, Waziri wa Mikopo na Uwezeshaji';photo.width=96;photo.height=96;photo.className='lc-minister-photo';photo.addEventListener('error',()=>{photo.hidden=true;});
  const profile=el('div',null,'lc-minister');profile.append(photo,el('p','PAULO MAHENDE GAITIRYA','lc-minister-name'),el('p','WAZIRI WA MIKOPO NA UWEZESHAJI · RUCUSO','lc-minister-role'));
  const copy=el('button','Nakili kumbukumbu','btn btn--primary lc-copy');copy.type='button';
  const feedback=el('p','','lc-copy-feedback');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  copy.addEventListener('click',async()=>{try{if(!window.navigator?.clipboard?.writeText)throw new Error('CLIPBOARD_UNAVAILABLE');await window.navigator.clipboard.writeText(saved.reference);feedback.textContent='Kumbukumbu imenakiliwa.';}catch{feedback.textContent='Haijanakiliwa. Bonyeza kwa muda mrefu namba ya kumbukumbu, kisha chagua Nakili / Copy.';}});
  const code=el('code',saved.reference,'case-secret lc-reference');code.tabIndex=0;
  $('lc-receipt').replaceChildren(profile,el('span','✓','lc-success-mark'),el('h2',editing?'Hongera! Mabadiliko yako yamehifadhiwa.':'Hongera! Taarifa zako zimewasilishwa kikamilifu.'),el('p','Mabadiliko ya taarifa hutenganishwa na usajili mpya katika batch ya wiki.','lc-batch-note'),el('p','NAMBA YAKO YA KUMBUKUMBU','lc-reference-label'),code,el('p','Ihifadhi kwa ufuatiliaji kupitia Wizara ya Mikopo. Tumia kumbukumbu hii pamoja na simu iliyosajiliwa kufungua na kuhariri taarifa zako.'),copy,feedback);
 }

 const dialog=$('lc-success-dialog');
 function openSuccess(){
  if(typeof dialog.showModal==='function'){if(!dialog.open)dialog.showModal();}
  else dialog.setAttribute('open','');
  $('lc-modal-close').focus?.();
 }
 function closeSuccess(){
  if(typeof dialog.close==='function')dialog.close();
  else dialog.removeAttribute?.('open');
  $('lc-show-receipt').focus?.();
 }
 $('lc-modal-close').addEventListener('click',closeSuccess);
 $('lc-show-receipt').addEventListener('click',openSuccess);
 dialog.addEventListener('close',()=>$('lc-show-receipt').focus?.());
 function finishSubmission(saved,editing=false){
  showReceipt(editing,saved);
  form.reset();$('lc-reopen').reset();for(const key of ['reference','phone'])$('lc-reopen').elements[key].value='';
  for(const key of ['full_name','index_number','registration_number','phone','gender'])f[key].value='';
  for(const g of Object.values(groups))f[g.field].checked=false;
  f.consent.checked=f.beneficiary_confirmed.checked=f.all_resolved.checked=false;
  clearErrors();mode(false);resolved();form.hidden=true;
  completed=true;receipt=null;
  $('lc-completed').hidden=false;
  $('lc-completed-reference').textContent=saved.reference;
  status('Hongera! Taarifa zako zimepokelewa. Hifadhi kumbukumbu kwenye popup.');
  openSuccess();
 }

 function mode(edit){$('lc-form-title').textContent=edit?'Sasisha changamoto zako':'Taarifa za mwanafunzi';f.index_number.readOnly=f.registration_number.readOnly=false;$('lc-resolved-label').hidden=!edit;$('lc-new').hidden=!edit;$('lc-save').textContent=edit?'Hifadhi mabadiliko':'Wasilisha taarifa';}
 function transferGender(){f.gender.required=(f.missing_transfer.checked||f.missing_continuing_allocation.checked)&&!f.all_resolved.checked;}
 f.missing_transfer.addEventListener('change',transferGender);f.missing_continuing_allocation.addEventListener('change',transferGender);
 function resolved(){transferGender();for(const g of Object.values(groups)){f[g.field].disabled=f.all_resolved.checked;if(f.all_resolved.checked)f[g.field].checked=false;}}
 f.all_resolved.addEventListener('change',resolved);
 $('lc-new').addEventListener('click',()=>{if(completed)return;receipt=null;form.reset();clearErrors();mode(false);resolved();$('lc-receipt').replaceChildren();status('Jaza rekodi mpya mara moja kwa mwanafunzi anayehusika.');});
 form.addEventListener('submit',async e=>{e.preventDefault();if(completed||saving)return;if(!open){submitError('Fomu haijawa tayari au imefungwa. Pakia ukurasa upya.');return;}for(const key of ['full_name','index_number','registration_number','phone']){if(key==='full_name')f[key].value=f[key].value.trim().replace(/\s+/g,' ');else f[key].value=f[key].value.replace(/\s+/g,'').toUpperCase();}const invalid=Object.keys(checks).filter(key=>!checkField(key));if(invalid.length){submitError('Taarifa hazijatumwa. Rekebisha sehemu zenye kosa.');f[invalid[0]].focus?.();return;}const p=normalize(f),issue=validate(p,!!receipt);if(issue){submitError(issue);return;}if(!form.reportValidity()){submitError('Hakiki taarifa zinazokosekana kwenye fomu.');return;}saving=true;$('lc-save').disabled=true;$('lc-save').textContent='Inatuma taarifa…';status('Inatuma taarifa zako. Tafadhali subiri…');
 try{const editing=!!receipt;const saved=await rpc('save_loan_challenge',{p_payload:p,p_reference:receipt?.reference||null,p_token:receipt?.tracking_token||null});if(!saved||typeof saved.reference!=='string'||!saved.reference)throw new Error('INVALID_SAVE_RESPONSE');finishSubmission(saved,editing);}
 catch(err){const key=String(err?.message||err).includes('INVALID_REG')?'registration_number':String(err?.message||err).includes('INVALID_INDEX')?'index_number':String(err?.message||err).includes('INVALID_PHONE')?'phone':null;if(key){fieldError(key,checks[key].message);f[key].focus?.();}submitError(error(err));}finally{saving=false;$('lc-save').disabled=completed;$('lc-save').textContent=completed?'Taarifa zimepokelewa':'Wasilisha taarifa';}});

 $('lc-reopen').addEventListener('submit',async e=>{
  e.preventDefault();if(saving)return;
  const lookup=e.currentTarget,button=$('lc-reopen-button');
  const reference=lookup.elements.reference.value.trim().toUpperCase(),phone=lookup.elements.phone.value.replace(/\s+/g,'');
  if(!reference||!/^0[67][0-9]{8}$/.test(phone)){submitError('Weka kumbukumbu na simu ya tarakimu 10 inayoanza 06 au 07 uliyotumia kujaza.');return;}
  button.disabled=true;
  try{
   const result=await rpc('open_loan_challenge',{p_reference:reference,p_phone:phone});
   if(result?.error)throw new Error(result.error);
   if(!result?.record||!result?.tracking_token)throw new Error('INVALID_REFERENCE_OR_PHONE');
   if(!open){submitError('Taarifa zimepatikana lakini kuhariri kumefungwa kwa sasa. Wasiliana na Wizara.');return;}
   receipt={reference:result.record.reference,tracking_token:result.tracking_token};completed=false;
   form.reset();clearErrors();
   for(const key of ['full_name','index_number','registration_number','phone','gender'])f[key].value=result.record[key]||'';
   for(const g of Object.values(groups))f[g.field].checked=result.record[g.field]===true;
   f.all_resolved.checked=!Object.values(groups).some(g=>result.record[g.field]);
   f.consent.checked=f.beneficiary_confirmed.checked=false;
   resolved();mode(true);form.hidden=false;$('lc-save').disabled=false;$('lc-completed').hidden=true;
   status('Taarifa zako zimefunguliwa. Rekebisha, thibitisha taarifa na ukubali masharti, kisha Hifadhi mabadiliko.');
   form.scrollIntoView?.({behavior:'smooth',block:'start'});
  }catch(err){submitError(error(err));}finally{button.disabled=false;}
 });
 let scheduleTimer=null,scheduleVersion=0;
 async function refreshSchedule(showStatus=true){
  const ticket=++scheduleVersion,info=await rpc('loan_challenges_info');if(ticket!==scheduleVersion)return;
  open=info?.is_open===true;
  if(!completed&&!saving)form.hidden=!open;
  const text=open?'INAPOKEA · Kufunga: '+date(info.closes_at):info.manually_open===false?'Kupokea kumesitishwa na msimamizi. Ratiba ya kawaida: Jumatatu 08:00–Ijumaa 17:00.':'IMEFUNGWA · Itafunguliwa: '+date(info.next_opens_at);
  $('lc-schedule').replaceChildren(el('h2','Ratiba ya kupokea taarifa'),el('p','Jumatatu saa 08:00 hadi Ijumaa saa 17:00 · Tanzania'),el('strong',text),el('p',info.batch_label||''));
  if(showStatus&&!completed&&!receipt&&!saving)status(open?'Jaza mara moja kwa usahihi. Taarifa zilizokwisha kujazwa hurekebishwa kupitia Hariri taarifa zako.':text);
  if(scheduleTimer!==null)window.clearTimeout?.(scheduleTimer);
  const target=open?info.closes_at:info.next_opens_at,delay=new Date(target)-new Date(info.server_now)+200;
  if(Number.isFinite(delay)&&delay>0&&window.setTimeout)scheduleTimer=window.setTimeout(()=>refreshSchedule(false).catch(e=>submitError(error(e))),Math.min(delay,300000));
 }
 window.addEventListener?.('focus',()=>refreshSchedule(false).catch(e=>submitError(error(e))));
 refreshSchedule().catch(e=>submitError(error(e)));
})();
