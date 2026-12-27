(function(){
 'use strict';
 const{$,rpc}=window.RucusoCommunity,{normalize,validate,error}=window.RucusoHeslbBeneficiary,form=$('hbr-form');let busy=false,key=crypto.randomUUID(),saved=false;
 function status(text,bad=false){$('hbr-status').textContent=text;$('hbr-status').className=bad?'ts-error':'';}
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||saved)return;
  const fields=form.elements,p=normalize({full_name:fields.full_name.value,registration_number:fields.registration_number.value,form_four_index:fields.form_four_index.value,gender:fields.gender.value,phone:fields.phone.value,heslb_confirmed:fields.heslb_confirmed.checked,consent:fields.consent.checked});
  const invalid=validate(p);if(invalid){status(error(invalid),true);return;}
  busy=true;$('hbr-submit').disabled=true;status('Inahifadhi taarifa zako…');
  try{const result=await rpc('submit_heslb_beneficiary_registration',{p_payload:p,p_key:key});if(!result?.reference)throw new Error('INVALID_RESPONSE');saved=true;form.reset();form.hidden=true;$('hbr-reference').textContent=result.reference;$('hbr-success').hidden=false;$('hbr-success').focus();status('TAARIFA ZAKO ZIMEHIFADHIWA. USIJAZE TENA.');}catch(e){status(error(e),true);}finally{busy=false;$('hbr-submit').disabled=false;}
 });
 $('hbr-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('hbr-reference').textContent);status('Kumbukumbu imenakiliwa.');}catch(_){status('Chagua na unakili namba ya kumbukumbu inayoonekana.');}});
 (async()=>{try{const info=await rpc('heslb_beneficiary_registration_info');if(info?.is_open!==true){status(error('INTAKE_CLOSED'),true);return;}form.hidden=false;status('Hakiki majina, Reg No, Index No na simu kabla ya kutuma.');}catch(e){status(error(e),true);}})();
})();
