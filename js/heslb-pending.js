// Public intake form for the temporary HESLB pending-disbursement collection.
// Reads the open/closed flag first, then submits through the one RPC the
// migration grants to anon. A closed form is shown as a notice, never as an
// error the student has to interpret, and a save that lands after closure still
// returns its reference — the settings row is locked during submission.
(function(){
 'use strict';
 const{$,rpc}=window.RucusoCommunity,{normalize,validate,error}=window.RucusoHeslbPending,form=$('hpd-form');let busy=false,key=crypto.randomUUID(),saved=false;
 function status(text,bad=false){$('hpd-status').textContent=text;$('hpd-status').className=bad?'ts-error':'';}
 function closed(){form.hidden=true;$('hpd-closed').hidden=false;$('hpd-closed').focus();status(error('INTAKE_CLOSED'),true);}
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||saved)return;
  const fields=form.elements,p=normalize({full_name:fields.full_name.value,registration_number:fields.registration_number.value,form_four_index:fields.form_four_index.value,gender:fields.gender.value,first_disbursement_pending:fields.first_disbursement_pending.checked,transfer_pending:fields.transfer_pending.checked});
  const invalid=validate(p);if(invalid){status(error(invalid),true);return;}
  busy=true;$('hpd-submit').disabled=true;status('Inahifadhi taarifa zako…');
  try{
   const result=await rpc('submit_heslb_pending_disbursement',{p_payload:p,p_key:key});
   if(!result?.reference)throw new Error('INVALID_RESPONSE');
   saved=true;form.reset();form.hidden=true;
   $('hpd-reference').textContent=result.reference;$('hpd-success').hidden=false;$('hpd-success').focus();
   status('TAARIFA ZAKO ZIMEHIFADHIWA. USIJAZE TENA.');
  }catch(e){status(error(e),true);if(String(e?.message||'').includes('INTAKE_CLOSED'))closed();}
  finally{busy=false;$('hpd-submit').disabled=false;}
 });
 $('hpd-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('hpd-reference').textContent);status('Kumbukumbu imenakiliwa.');}catch(_){status('Chagua na unakili namba ya kumbukumbu inayoonekana.');}});
 (async()=>{try{const info=await rpc('heslb_pending_disbursement_info');if(info?.is_open!==true){closed();return;}form.hidden=false;status('Hakiki majina, Form Four Index, Reg No na uthibitisho wa hali mbili kabla ya kutuma.');}catch(e){status(error(e),true);}})();
})();
