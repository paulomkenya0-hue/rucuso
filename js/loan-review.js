(function(){
 'use strict';
 const{$,rpc}=window.RucusoCommunity,{normalize,validate,error}=window.RucusoLoanReview,form=$('uf-form');let busy=false,key=crypto.randomUUID(),saved=false;
 function status(text,bad=false){$('uf-status').textContent=text;$('uf-status').className=bad?'uf-error':'';}
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||saved)return;
  const fields=form.elements,p=normalize({full_name:fields.full_name.value,index_number:fields.index_number.value,registration_number:fields.registration_number.value,gender:fields.gender.value,phone:fields.phone.value,applied_unfunded:fields.applied_unfunded.checked,consent:fields.consent.checked,death_certificate_attached:fields.death_certificate_attached.checked,tasaf_declared:fields.tasaf_declared.checked});
  const invalid=validate(p);if(invalid){status(error(invalid),true);return;}
  busy=true;$('uf-submit').disabled=true;status('Inahifadhi taarifa zako…');
  try{const result=await rpc('submit_unfunded_loan',{p_payload:p,p_key:key});if(!/^[A-Z0-9]{10}$/.test(result?.reference||''))throw new Error('INVALID_RESPONSE');saved=true;form.reset();form.hidden=true;$('uf-reference').textContent=result.reference;const message='Habari Waziri wa Mikopo na Uwezeshaji. Nimejaza fomu ya walioomba mkopo HESLB lakini hawakupata. Kumbukumbu yangu ni '+result.reference+'. Nitaambatanisha screenshot ya sehemu ya Demographic ya maombi yangu kwa uhakiki.';$('uf-whatsapp').href='https://wa.me/255795207729?text='+encodeURIComponent(message);$('uf-success').hidden=false;$('uf-success').focus();status('TAARIFA ZAKO ZIMEHIFADHIWA. USIJAZE TENA.');}catch(e){status(error(e),true);}finally{busy=false;$('uf-submit').disabled=false;}
 });
 $('uf-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('uf-reference').textContent);status('Kumbukumbu imenakiliwa.');}catch(_){status('Chagua na unakili namba ya kumbukumbu inayoonekana.');}});
 (async()=>{try{const info=await rpc('unfunded_loans_info');if(info?.is_open!==true){status(error('INTAKE_CLOSED'),true);return;}form.hidden=false;status('Hakiki majina, Reg No, Index No na simu kabla ya kutuma.');}catch(e){status(error(e),true);}})();
})();
