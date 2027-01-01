/* Separate January fee campaign; browser holds only the approved roster for this session. */
(async()=>{'use strict';
const $=id=>document.getElementById(id), api=window.RucusoAPI;
const session=await window.RucusoGuard.requireRole(['super_admin'],{loginUrl:'/admin/login/'});if(!session)return;
const BASIC="@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",EXT='^{}\\[~]|€\f';
const one=s=>{const cs=[...s],u=cs.some(c=>!BASIC.includes(c)&&!EXT.includes(c));return !!s&&!/[\u0000-\u001f\u007f]/.test(s)&&(u?s.length:cs.reduce((n,c)=>n+(EXT.includes(c)?2:1),0))<=(u?70:160);};
const message=r=>$('feeTemplate').value.trim().replace(/\{NAME\}/g,()=>r.name.trim().split(/\s+/)[0]);
const hash=async p=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('fee-2027-01-05:'+p))),b=>b.toString(16).padStart(2,'0')).join('');
const csv=text=>{const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"'&&!cell)quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw Error('CSV ina alama za kunukuu zisizofungwa.');if(cell||row.length){row.push(cell.replace(/\r$/,''));rows.push(row);}return rows;};
let groups=[],selected=new Set(),statuses=new Map(),busy=false,stop=false,locked=true,historyReady=false,liveEnabled=null,feeEnabled=null;
const notice=(id,t)=>{$(id).textContent=t;};
const current=()=>$('feeBatch').value==='all'?groups.flat():groups[Number($('feeBatch').value)]||[];
const chosen=()=>current().filter(r=>selected.has(r.phone)&&!statuses.has(r.hash));
const valid=()=> $('feeTemplate').value.trim().length<=160&&$('feeTemplate').value.includes('{NAME}')&&chosen().length>0&&chosen().every(r=>one(message(r)));
function blockers(){
  const reasons=[];
  if(busy) reasons.push('Subiri ombi la sasa likamilike.');
  if(!historyReady) reasons.push('Historia haijathibitishwa. Bonyeza Sasisha historia ya kampeni.');
  else if(locked) reasons.push('Kuna ombi linaloendelea au historia ya zamani isiyoweza kutengwa kwa mpokeaji. Hakiki DARSMS kabla ya kutuma.');
  if(liveEnabled!==true||feeEnabled!==true) reasons.push('Live SMS au kampeni ya ada haijawashwa au hali yake haijathibitishwa.');
  if(!$('feeAuthorized').checked) reasons.push('Thibitisha tarehe, ujumbe wa Rais na ridhaa.');
  if(!chosen().length) reasons.push('Chagua angalau mwanafunzi mmoja ambaye hajatumiwa.');
  if(!$('feeTemplate').value.includes('{NAME}')) reasons.push('Weka {NAME} kwenye ujumbe.');
  if($('feeTemplate').value.trim().length>160||chosen().some(r=>!one(message(r)))) reasons.push('Ujumbe unazidi SMS moja au una alama zisizoruhusiwa.');
  if(!$('feeReview').checked) reasons.push('Thibitisha kuwa umehakiki wapokeaji na ujumbe.');
  return reasons;
}
function buttons(){$('feeSelectAll').disabled=busy;$('feeClear').disabled=busy;const reasons=blockers();$('feeSend').disabled=reasons.length>0;$('feeSend').title=reasons.join(' ');notice('feeBlockers',reasons.length?'Utumaji umezuiwa: '+reasons.join(' '):'Orodha iko tayari. Thibitisha kabla ya kutuma SMS halisi.');$('feeStop').disabled=!busy;}
function render(){const body=$('feeRows');body.replaceChildren();for(const r of current()){const tr=document.createElement('tr'),td=document.createElement('td'),c=document.createElement('input');c.type='checkbox';c.style.width='auto';c.checked=selected.has(r.phone)&&!statuses.has(r.hash);c.disabled=busy||statuses.has(r.hash);c.onchange=()=>{if(c.checked)selected.add(r.phone);else selected.delete(r.phone);$('feeReview').checked=false;render();};td.append(c);tr.append(td);for(const v of [r.name,r.reg||'—',($('feeShowPhone').checked?r.phone:'••••••'+r.phone.slice(-4)),message(r)+(one(message(r))?' [1]':' [ZIDI 1 / HAKIKI]'),statuses.get(r.hash)||'Inasubiri']){const x=document.createElement('td');x.textContent=v;tr.append(x);}body.append(tr);}notice('feeTotals',`Kundi: ${current().length} | Umechagua: ${chosen().length} | Makadirio: ${valid()?chosen().length:'hakiki'} credits | Kampeni: ${groups.flat().length}/990`);buttons();}
function selectBatch(){selected=new Set();$('feeReview').checked=false;render();}
$('feeSelectAll').onclick=()=>{if(busy)return;selected=new Set(current().filter(r=>!statuses.has(r.hash)).map(r=>r.phone));$('feeReview').checked=false;render();};$('feeClear').onclick=()=>{if(!busy)selectBatch();};$('feeShowPhone').onchange=render;$('feeBatch').onchange=selectBatch;$('feeTemplate').oninput=()=>{$('feeReview').checked=false;render();};$('feeReview').onchange=buttons;$('feeAuthorized').onchange=()=>{$('feeReview').checked=false;buttons();};
async function history(){historyReady=false;locked=true;buttons();const h=await api.smsConsole({action:'fee_history'});statuses=new Map(h.rows.map(r=>[r.recipient_hash,r.state]));liveEnabled=h.live_enabled===true;feeEnabled=h.fee_enabled===true;locked=h.rows.some(r=>r.state==='submitting')||!!h.unresolved?.length;historyReady=true;const old=(h.unresolved||[]).filter(r=>r.state==='unknown'&&r.recipient_count===1);if(old.length===1&&!$('feeOldBatch').value){$('feeOldBatch').value=old[0].id;$('feeRecovery').open=true;}const unknown=h.rows.filter(r=>r.state==='unknown').length; const rejected=h.rows.filter(r=>r.state==='rejected').length; if(locked)notice('feeProgress','Kuna ombi linaloendelea au historia ya zamani inayohitaji uhakiki.');else notice('feeProgress',`Historia imehakikiwa. Unknown: ${unknown}; rejected: ${rejected}. Wamewekwa pembeni; hawatarudiwa.`);const node=$('feeHistoryRows');node.replaceChildren();for(const r of h.rows){const p=document.createElement('p');p.textContent=`${new Date(r.created_at).toLocaleString('sw-TZ')} | ${r.kind} | ${r.state} `;if(r.provider_id){const b=document.createElement('button');b.type='button';b.className='sec';b.textContent='Ripoti';b.onclick=async()=>{b.disabled=true;try{const v=await api.smsConsole({action:'fee_status',hash:r.recipient_hash});b.textContent=v.status;}catch(e){b.textContent='Hitilafu; jaribu tena';}finally{b.disabled=false;}};p.append(b);}node.append(p);}render();}
$('feeHistory').onclick=async()=>{try{await history();}catch(e){locked=true;historyReady=false;notice('feeProgress',String(e.code||e.message));buttons();}};
// Read-only requests may be retried; paid sends must never be retried here.
async function readWithRetry(body, progress) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { return await api.smsConsole(body); }
    catch (error) {
      const detail = String(error.code || error.message || error);
      const transient = /failed to send a request|fetch|network|timeout|relay|connection|mtandao/i.test(detail);
      if (!transient || attempt === 3) throw error;
      if (progress) progress(attempt);
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
}
$('feePlan').onclick = async () => {
  if (busy) return;
  if (!$('feeAuthorized').checked) { notice('feeNotice','Thibitisha ruhusa kwanza.'); return; }
  busy = true; locked = true; groups = []; selected = new Set();
  $('feeReview').checked = false;
  const sel = $('feeBatch'); sel.replaceChildren();
  const controls = ['feePlan','feeCsv','feeBatch','feeAuthorized','feeReview','feeTemplate','feeHistory','feeReconcile'];
  controls.forEach(id => $(id).disabled = true);
  render();
  let checked = 0, total = 0;
  try {
    const file = $('feeCsv').files[0];
    if (!file || file.size > 2000000) throw Error('Chagua CSV halali yenye ukubwa usiozidi 2 MB.');
    const data = csv((await file.text()).replace(/^\uFEFF/,''));
    const head = (data.shift() || []).map(v => v.trim().toLowerCase());
    for (const k of ['reg','index','phone']) if (!head.includes(k)) throw Error('CSV lazima iwe na reg,index,phone.');
    const rows = data.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(['reg','index','phone'].map(k => [k,(r[head.indexOf(k)] || '').trim()])));
    total = rows.length;
    if (!total || total > 3000) throw Error('CSV lazima iwe na rekodi 1 hadi 3000.');
    const verified = [], seen = new Set();
    // Smaller verification queries, independent of the 100-recipient review batches.
    const chunkSize = 25;
    while (checked < total) {
      const end = Math.min(checked + chunkSize,total);
      const range = `${checked + 1}-${end}/${total}`;
      notice('feeNotice',`Inahakiki CSV ${range}...`);
      const result = await readWithRetry({action:'fee_check',rows:rows.slice(checked,end)}, attempt => notice('feeNotice',`Muunganisho umekatika. Uhakiki ${range}; jaribio ${attempt + 1}/3...`));
      if (!Array.isArray(result?.rows)) throw Error('INVALID_VERIFICATION_RESPONSE');
      for (const r of result.rows) if (!seen.has(r.phone)) { seen.add(r.phone); verified.push(r); }
      checked = end;
    }
    const students = verified.slice(0,990);
    for (const r of students) r.hash = await hash(r.phone);
    for (let i = 0; i < students.length; i += 100) groups.push(students.slice(i,i+100));
    groups.forEach((g,i) => sel.add(new Option(`Batch ${String(i+1).padStart(2,'0')} — Wanafunzi (${g.length})`,String(i))));
    sel.add(new Option(`Wote (${students.length}) — tuma waliobaki`, 'all'), 0);
    sel.value = 'all';
    notice('feeNotice',`CSV: ${total}; halali: ${verified.length}; waliopangwa: ${students.length} (max 990). Hakuna SMS iliyotumwa.`);
    try { await history(); }
    catch (e) { locked = true; notice('feeProgress',`CSV imehakikiwa, lakini historia haipatikani: ${String(e.code||e.message)}. Sasisha historia kabla ya kutuma.`); }
    selectBatch();
  } catch (e) {
    groups = []; locked = true; sel.replaceChildren();
    notice('feeNotice',`Uhakiki umesimama (${checked}/${total}). ${String(e.code||e.message)}. Hakuna SMS iliyotumwa; pakia tena baada ya muunganisho kurejea.`);
  } finally {
    busy = false; controls.forEach(id => $(id).disabled = false); render();
  }
};
$('feeReconcile').onclick=async()=>{if(busy)return;if(!confirm('Nimehakiki report ya DARSMS na ujumbe wa awali. Unganisha historia bila kutuma tena?'))return;busy=true;buttons();$('feeReconcile').disabled=true;try{const v=await api.smsConsole({action:'fee_reconcile',id:$('feeOldBatch').value.trim(),provider_id:$('feeProviderId').value.trim(),message:$('feeOldMessage').value,confirm:true});notice('feeRecoveryNote',`Report: ${v.status}. Namba imezuiwa kutumwa tena kwenye kampeni.`);await history();notice('feeProgress',locked?'Bado kuna maombi yanayozuia utumaji.':'Historia imehakikiwa. Chagua wapokeaji wapya; unknown wamewekwa pembeni.');}catch(e){notice('feeRecoveryNote',String(e.code||e.message));}finally{busy=false;$('feeReconcile').disabled=false;render();}};
$('feeStop').onclick=()=>{stop=true;notice('feeProgress','Itasimama baada ya ombi la sasa.');};
// One confirmation, sequential per-recipient requests; never auto-retry a paid request.
$('feeSend').onclick=async()=>{
  if(blockers().length||!valid()){buttons();return;}
  const rows=chosen(),template=$('feeTemplate').value.trim();
  if(!confirm(`Tuma SMS halisi kwa hadi ${rows.length} waliochaguliwa? Mfumo utaruka walio na historia na utahifadhi credits 10.`))return;
  busy=true;stop=false;
  const controls=['feeBatch','feeTemplate','feePlan','feeCsv','feeAuthorized','feeReview','feeHistory','feeReconcile'];
  controls.forEach(id=>$(id).disabled=true);render();
  let accepted=0,unknown=0,rejected=0,skipped=0,processed=0,consecutiveIssues=0,sendError='';
  const progress=()=>`Maombi ${processed}/${rows.length} | Imepokelewa ${accepted} | Unknown ${unknown} | Rejected ${rejected} | Imepitwa ${skipped} | Yaliyobaki ${rows.length-processed}.`;
  try{
    for(const r of rows){
      if(stop)break;
      if(statuses.has(r.hash)){skipped++;processed++;continue;}
      // If transport fails, do not guess whether the server claimed the recipient.
      const v=await api.smsConsole({action:'fee_send',row:r,template,authorized:true,confirm:true});
      if(!v||!['accepted','unknown','rejected','submitting'].includes(v.state))throw Error('INVALID_SUBMISSION_RESPONSE');
      statuses.set(r.hash,v.state);processed++;
      if(v.duplicate){skipped++;if(v.state==='submitting')throw Error('SUBMISSION_IN_PROGRESS');}
      else if(v.state==='accepted'){accepted++;consecutiveIssues=0;}
      else if(v.state==='unknown'){
        unknown++;consecutiveIssues++;
        // Only a persisted per-recipient bad response may be skipped. Systemic failures stop the run.
        if(v.error_code!=='DARSMS_BAD_RESPONSE')throw Error(v.error_code||'SUBMISSION_UNKNOWN');
        if(consecutiveIssues>=3)throw Error('DARSMS_REPEATED_BAD_RESPONSE');
      }else if(v.state==='rejected'){
        rejected++;consecutiveIssues++;
        // Isolated explicit rejections can be reviewed later. Stop on systemic errors.
        if(v.error_code&&v.error_code!=='DARSMS_REQUEST_FAILED')throw Error(v.error_code);
        if(consecutiveIssues>=3)throw Error('DARSMS_REPEATED_REJECTION');
      }else throw Error('SUBMISSION_IN_PROGRESS');
      notice('feeProgress',progress());
      await new Promise(ok=>setTimeout(ok,1100));
    }
  }catch(e){sendError=String(e.code||e.message||e);}
  finally{
    busy=false;controls.forEach(id=>$(id).disabled=false);$('feeReview').checked=false;
    try{await history();}catch(e){locked=true;historyReady=false;sendError=sendError||'HISTORY_UNAVAILABLE';}
    notice('feeProgress',`${progress()} ${sendError?'Imesimama: '+sendError+'. Hakiki kabla ya kuendelea.':stop?'Imesimamishwa na admin.':'Uendeshaji umekamilika.'} Unknown si failed; hakuna SMS iliyojaribiwa tena automatically.`);
    render();
  }
};
buttons();try{await history();}catch(e){locked=true;notice('feeProgress','Historia haipatikani; hakiki kabla ya kutuma.');buttons();}
})().catch(()=>{const e=document.getElementById('feeNotice');if(e)e.textContent='Imeshindwa kuanzisha kampeni.';});
