// HESLB pending-disbursement intake — shared normalisation, validation and
// error copy for the public form and the admin dashboard (migration 041).
//
// Everything the student types is upper-cased here before it is ever sent, so
// the payload that reaches submit_heslb_pending_disbursement() is already in
// the shape the database stores. The migration repeats the same rules as CHECK
// constraints: the browser copy is a courtesy, not the boundary.
(function(){
 'use strict';
 function normalize(x){
  const g=String(x.gender||'').trim().toUpperCase();
  return{
   full_name:String(x.full_name||'').trim().replace(/\s+/g,' ').toUpperCase(),
   registration_number:String(x.registration_number||'').replace(/\s/g,'').toUpperCase(),
   form_four_index:String(x.form_four_index||'').replace(/\s/g,'').toUpperCase(),
   gender:g==='M'?'MALE':g==='F'?'FEMALE':g,
   first_disbursement_pending:x.first_disbursement_pending===true,
   transfer_pending:x.transfer_pending===true
  };
 }
 function validate(p){
  if(p.full_name.length<5||p.full_name.length>150||p.full_name.split(' ').length<3)return'INVALID_NAME';
  // Any RU/ programme code is legitimate (BAFIT, FASS, LAW, ICT-ENG, …).
  if(!/^RU\/[A-Z0-9-]+\/[0-9]{4}\/[0-9]{1,8}$/.test(p.registration_number))return'INVALID_REG';
  if(!/^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$/.test(p.form_four_index))return'INVALID_INDEX';
  if(!['MALE','FEMALE'].includes(p.gender))return'INVALID_GENDER';
  if(!p.first_disbursement_pending||!p.transfer_pending)return'CONFIRMATION_REQUIRED';
  return'';
 }
 function error(e){
  const raw=String(e?.message||e||'')+' '+String(e?.code||'');
  const messages={
   INVALID_NAME:'WEKA MAJINA MATATU KAMILI — JINA LA KWANZA, LA KATI NA LA MWISHO.',
   INVALID_REG:'REGISTRATION NUMBER YA CHUO SI SAHIHI. IANZE NA RU/ IKIFUATIWA NA PROGRAMU, MWAKA NA NAMBA. MFANO: RU/BAFIT/2025/0001.',
   INVALID_INDEX:'FORM FOUR INDEX NUMBER SI SAHIHI. MFANO: S1234.0001.2000 AU P1234.0001.2000. TUMIA S AU P MOJA TU, USIANDIKE S/P.',
   INVALID_GENDER:'CHAGUA JINSIA: MALE AU FEMALE.',
   CONFIRMATION_REQUIRED:'THIBITISHA KILA MOJA YA HALI MBILI ZINAZOHITAJIKA KABLA YA KUTUMA.',
   DUPLICATE_REG:'REGISTRATION NUMBER HII IMESHATUMWA AWALI. USIJAZE TENA; WASILIANA NA WIZARA KWA MAREKEBISHO.',
   DUPLICATE_INDEX:'FORM FOUR INDEX NUMBER HII IMESHATUMWA AWALI. USIJAZE TENA; WASILIANA NA WIZARA KWA MAREKEBISHO.',
   DUPLICATE_STUDENT:'TAARIFA HIZI ZIMESHATUMWA AWALI. USIJAZE TENA; WASILIANA NA WIZARA KWA MAREKEBISHO.',
   INTAKE_CLOSED:'USAJILI HUU WA MUDA UMEFUNGWA. HAKUNA TAARIFA MPYA ZINAZOPOKELEWA KWA SASA.',
   REQUEST_CHANGED:'OMBI LA AWALI LINAHITAJI KUHAKIKIWA. RUDISHA TAARIFA ULIZOTUMA AU WASILIANA NA WIZARA.',
   NOT_AUTHORIZED:'HUNA RUHUSA YA KUONA AU KUBADILISHA ORODHA HII.',
   RECORD_NOT_FOUND:'REKODI HAIPO AU IMESHAONDOLEWA.',
   INVALID_REQUEST:'OMBI SI SAHIHI. JARIBU TENA.'
  };
  for(const[k,v]of Object.entries(messages))if(raw.includes(k))return v;
  if(/42P01|PGRST20[25]|schema cache|does not exist/.test(raw))return'HUDUMA HAIJAWASHWA KWENYE DATABASE. MSIMAMIZI AHAKIKI MIGRATION 041.';
  return'HATUA HAIJAKAMILIKA. HAKIKI MTANDAO KISHA JARIBU TENA.';
 }
 window.RucusoHeslbPending={normalize,validate,error};
})();
