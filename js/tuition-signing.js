(function(){
 'use strict';
 const{$,rpc}=window.RucusoCommunity,{normalize,validate,error}=window.RucusoTuition,form=$('ts-form');let busy=false,key=crypto.randomUUID(),saved=false;
 function status(text,bad=false){$('ts-status').textContent=text;$('ts-status').className=bad?'ts-error':'';}
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||saved)return;
  const fields=form.elements,p=normalize({full_name:fields.full_name.value,index_number:fields.index_number.value,registration_number:fields.registration_number.value,gender:fields.gender.value,phone:fields.phone.value,tuition_confirmed:fields.tuition_confirmed.checked,sms_consent:fields.sms_consent.checked});
  const invalid=validate(p);if(invalid){status(error(invalid),true);return;}
  busy=true;$('ts-submit').disabled=true;status('Inahifadhi taarifa zako…');
  try{const result=await rpc('submit_tuition_signing',{p_payload:p,p_key:key});if(!result?.reference)throw new Error('INVALID_RESPONSE');saved=true;form.reset();form.hidden=true;$('ts-reference').textContent=result.reference;$('ts-success').hidden=false;$('ts-success').focus();status('TAARIFA ZAKO ZIMEHIFADHIWA. USIJAZE TENA.');}catch(e){status(error(e),true);}finally{busy=false;$('ts-submit').disabled=false;}
 });
 $('ts-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('ts-reference').textContent);status('Kumbukumbu imenakiliwa.');}catch(_){status('Chagua na unakili namba ya kumbukumbu inayoonekana.');}});
 (async()=>{try{const info=await rpc('tuition_signing_info');if(info?.is_open!==true){status(error('INTAKE_CLOSED'),true);return;}form.hidden=false;status('Hakiki majina, Reg No, Index No na simu kabla ya kutuma.');}catch(e){status(error(e),true);}})();
})();
