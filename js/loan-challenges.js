(function(){
 'use strict';
 const {$,el,rpc}=window.RucusoCommunity,{groups,normalize,validate,error}=window.RucusoLoanChallenges;
 const form=$('lc-form'),f=form.elements;let open=false,receipt=null;
 const status=(t,isError=false)=>{
 for(const id of ['lc-status','lc-submit-status']){
  const n=$(id);if(!n)continue;
  n.textContent=t;
  n.setAttribute('data-state',isError?'error':'normal');
  n.setAttribute('role',isError?'alert':'status');
  n.setAttribute('aria-live',isError?'assertive':'polite');
 }
};function submitError(t){status(t,true);$('lc-submit-status').scrollIntoView?.({behavior:'smooth',block:'center'});}
 const checks={index_number:{test:/^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$/,message:'Index Number si sahihi. Tumia S5230.0178.2021 au P5230.0178.2021; usiandike S/P.'},registration_number:{test:/^RU\/[A-Z0-9-]+\/[0-9]{4}\/[0-9]{1,8}$/,message:'Registration Number si sahihi. Tumia mfano RU/BAFIT/2024/007.'},phone:{test:/^0[67][0-9]{8}$/,message:'Namba ya simu iwe tarakimu 10 zinazoanza 06 au 07.'}};
 function fieldError(key,message){const node=$('lc-'+key+'-error');node.textContent=message;node.hidden=!message;f[key].setAttribute('aria-invalid',message?'true':'false');}
 function checkField(key){const rule=checks[key],value=f[key].value.replace(/\s+/g,'').toUpperCase();const message=rule.test.test(value)?'':rule.message;fieldError(key,message);return !message;}
 for(const key of Object.keys(checks)){f[key].addEventListener('blur',()=>checkField(key));f[key].addEventListener('input',()=>{if(!$('lc-'+key+'-error').hidden)checkField(key);});}
 function clearErrors(){for(const key of Object.keys(checks))fieldError(key,'');}

 function mode(edit){$('lc-form-title').textContent=edit?'Sasisha changamoto zako':'Taarifa za mwanafunzi';f.index_number.readOnly=f.registration_number.readOnly=edit;$('lc-resolved-label').hidden=!edit;$('lc-new').hidden=!edit;$('lc-save').textContent=edit?'Hifadhi mabadiliko':'Wasilisha taarifa';}
 function transferGender(){f.gender.required=(f.missing_transfer.checked||f.missing_continuing_allocation.checked)&&!f.all_resolved.checked;}
 f.missing_transfer.addEventListener('change',transferGender);f.missing_continuing_allocation.addEventListener('change',transferGender);
 function resolved(){transferGender();for(const g of Object.values(groups)){f[g.field].disabled=f.all_resolved.checked;if(f.all_resolved.checked)f[g.field].checked=false;}}
 f.all_resolved.addEventListener('change',resolved);
 $('lc-new').addEventListener('click',()=>{receipt=null;form.reset();clearErrors();mode(false);resolved();$('lc-receipt').replaceChildren();status('Jaza rekodi mpya mara moja kwa mwanafunzi anayehusika.');});
 form.addEventListener('submit',async e=>{e.preventDefault();if(!open){submitError('Fomu haijawa tayari au imefungwa. Pakia ukurasa upya.');return;}for(const key of ['full_name','index_number','registration_number','phone']){if(key==='full_name')f[key].value=f[key].value.trim().replace(/\s+/g,' ');else f[key].value=f[key].value.replace(/\s+/g,'').toUpperCase();}const invalid=Object.keys(checks).filter(key=>!checkField(key));if(invalid.length){submitError('Taarifa hazijatumwa. Rekebisha sehemu zenye kosa.');f[invalid[0]].focus?.();return;}const p=normalize(f),issue=validate(p,!!receipt);if(issue){submitError(issue);return;}if(!form.reportValidity()){submitError('Hakiki taarifa zinazokosekana kwenye fomu.');return;}$('lc-save').disabled=true;$('lc-save').textContent='Inatuma taarifa…';status('Inatuma taarifa zako. Tafadhali subiri…');
 const editing=!!receipt;try{receipt=await rpc('save_loan_challenge',{p_payload:p,p_reference:receipt?.reference||null,p_token:receipt?.tracking_token||null});mode(true);$('lc-receipt').replaceChildren(el('h2',editing?'Hongera! Mabadiliko yako yamehifadhiwa.':'Hongera! Taarifa zako zimewasilishwa kikamilifu.'),el('p','Namba yako ya kumbukumbu / ufuatiliaji'),el('code',receipt.reference,'case-secret'),el('p','Tumia namba hii unapowasiliana na Wizara ya Mikopo kwa ufuatiliaji au marekebisho. Unaweza kusasisha hapa kabla ya kufunga ukurasa. Kujaza si uthibitisho wa malipo.'));status('Hongera! Hifadhi namba yako ya kumbukumbu iliyo hapa chini.');$('lc-receipt').scrollIntoView?.({behavior:'smooth',block:'center'});}
 catch(err){const key=String(err?.message||err).includes('INVALID_REG')?'registration_number':String(err?.message||err).includes('INVALID_INDEX')?'index_number':String(err?.message||err).includes('INVALID_PHONE')?'phone':null;if(key){fieldError(key,checks[key].message);f[key].focus?.();}submitError(error(err));}finally{$('lc-save').disabled=false;$('lc-save').textContent=receipt?'Hifadhi mabadiliko':'Wasilisha taarifa';}});

 rpc('loan_challenges_info').then(info=>{open=info?.is_open===true;form.hidden=!open;status(open?'Jaza taarifa kwa usahihi na chagua changamoto zote zinazokuhusu.':'Kupokea na kusasisha taarifa kumefungwa kwa sasa.');}).catch(e=>submitError(error(e)));
})();
