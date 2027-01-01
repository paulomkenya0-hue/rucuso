/* RUCUSO SMS console. All spending and recipient checks are repeated server-side. */
(async function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const session = await window.RucusoGuard.requireRole(['super_admin'], { loginUrl: '/admin/login/' });
  if (!session) return;
  const API = window.RucusoAPI;
  $('gate').classList.add('hidden'); $('body').classList.remove('hidden');
  $('whoami').textContent = `${session.profile.full_name} (${session.profile.role})`;
  $('logoutBtn').onclick = () => window.RucusoGuard.logout('/');
  const BATCH_SIZE = 100;
  const MAX = 5000;
  const fields = ['source','filterFaculty','filterYear','filterStatus','singlePhone'];
  const BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
  const EXT = '^{}\\[~]|€\f';
  const metrics = message => {
    const chars = [...message], unicode = chars.some(c=>!BASIC.includes(c)&&!EXT.includes(c));
    const size = c => unicode ? c.length : EXT.includes(c) ? 2 : 1;
    const units=chars.reduce((n,c)=>n+size(c),0); let parts=units?1:0;
    if(units>(unicode?70:160)){let used=0; for(const c of chars){if(used+size(c)>(unicode?67:153)){parts++;used=0;} used+=size(c);}}
    return {units,parts,encoding:unicode?'Unicode':'GSM-7'};
  };
  const normalize = phone => {const p=String(phone||'').replace(/[\s()-]/g,'');return /^\+255[678]\d{8}$/.test(p)?p:/^255[678]\d{8}$/.test(p)?'+'+p:/^0[678]\d{8}$/.test(p)?'+255'+p.slice(1):null;};
  const errors = {
    SMS_PROVIDER_NOT_CONFIGURED:'DARSMS_API_KEY haijawekwa kwenye Supabase secrets.', DARSMS_AUTH_ERROR:'DARSMS API key haikubaliki au akaunti imezuiwa.', DARSMS_NETWORK_ERROR:'DARSMS haijajibu. Usirudie utumaji wenye hali isiyojulikana.', DARSMS_BAD_RESPONSE:'Jibu la DARSMS halikutarajiwa.', DARSMS_REQUEST_FAILED:'DARSMS imekataa ombi.', DARSMS_RATE_LIMIT:'Maombi mengi; subiri kabla ya kusasisha.', DATABASE_ERROR:'Database haijajibu. Hakikisha migration 042 imewekwa.', FORBIDDEN_NOT_SUPER_ADMIN:'Akaunti hii haina ruhusa.', NOT_AUTHENTICATED:'Ingia tena.', LIVE_BATCH_LIMIT:'Kikomo cha majaribio: chagua mpokeaji mmoja; washa bulk kwenye Supabase baada ya jaribio.', LIVE_DISABLED:'Live SMS imezimwa kwenye Supabase.', SENDER_NOT_APPROVED:'Sender RUCUSO haijaidhinishwa.', INSUFFICIENT_CREDITS:'Salio halitoshi.', RECIPIENTS_CHANGED:'Orodha imebadilika; hesabu tena.', INVALID_MESSAGE:'Ujumbe unazidi sehemu tatu au una herufi zisizoruhusiwa.', REFRESH_COOLDOWN:'Subiri dakika moja kabla ya kusasisha kundi hili.', REQUEST_ALREADY_SUBMITTED:'Ombi hili lilishapokelewa. Angalia historia.', SUBMISSION_UNKNOWN:'Hali ya ombi haijulikani. Hakiki DARSMS kabla ya kutuma tena.'
  };
  const errorText=e=>errors[e?.code]||'Hitilafu: '+String(e?.code||e?.message||'UNKNOWN').slice(0,180);
  const say=(id,text,bad=false)=>{$(id).textContent=text;$(id).classList.toggle('err',bad);};
  HESLBImport.FACULTIES.forEach(f=>$('filterFaculty').add(new Option(f,f)));
  for(let i=1;i<=7;i++) $('filterYear').add(new Option(`Mwaka ${i}`,String(i)));
  let recipients=[], gateway=null, sending=false, counting=false, stopped=false, revision=0, reviewRequired=false, gatewayBusy=false, historyBusy=false;
  const selected=()=>({faculty:$('filterFaculty').value,year:$('filterYear').value,status:$('filterStatus').value});
  const message=()=>$('messageInput').value.trim();
  const credits=()=>metrics(message()).parts*recipients.length;
  const valid=()=>message().length>0&&message().length<=480&&metrics(message()).parts<=3&&!/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(message());
  function render(){const m=message(), v=metrics(m);$('charCount').textContent=`${$('messageInput').value.length} / 480`;$('segmentCount').textContent=`${v.encoding} • ${v.units} units • ${v.parts} SMS`;$('previewBubble').textContent=m||'Ujumbe wako utaonekana hapa.';$('previewBubble').classList.toggle('is-empty',!m);$('creditEstimate').textContent=`Makadirio: ${credits().toLocaleString()} credits`;$('previewButton').disabled=sending||counting||!recipients.length||!valid();$('sendButton').disabled=sending||counting||historyBusy||gatewayBusy||reviewRequired||!recipients.length||!valid()||!gateway?.approved||!gateway?.live||credits()>gateway.balance||(gateway.max_recipients===1&&recipients.length!==1);}
  function clearSelection(){revision++;recipients=[];$('recipientList').hidden=true;$('recipientList').replaceChildren();say('recipientMessage','Hesabu wapokeaji tena.');render();}
  fields.forEach(id=>$(id).addEventListener('change',()=>{clearSelection();$('sourceNote').textContent=$('source').value==='tuition'?'Wapokeaji lazima wawe wamilifu, wamekubali SMS na walingane na rejista kwa index na simu. Hali ya kusaini haijarekodiwa.':'Tumia orodha ya jumla kwa taarifa rasmi zilizoidhinishwa pekee; si orodha ya ridhaa ya kusaini ada.'; if($('source').value==='tuition') $('filterStatus').value='active'; $('filterStatus').disabled=$('source').value==='tuition';}));
  $('filterStatus').disabled=true;
  $('singlePhone').addEventListener('input',clearSelection);
  $('messageInput').oninput=render;
  $('templateButton').onclick=()=>{$('messageInput').value='Ndugu mnufaika, unakumbushwa kufika ofisi husika kwa ajili ya kusaini ada ya mkopo. Wizara ya Mikopo RUCUSO.';render();};
  async function refreshBalance(){if(gatewayBusy)return;gatewayBusy=true;$('refreshBalance').disabled=true;gateway=null;render();say('gatewayMessage','Inahakiki DARSMS...');try{gateway=await API.smsConsole({action:'overview'});$('balance').textContent=gateway.balance.toLocaleString();$('senderStatus').textContent=gateway.approved?'Imeidhinishwa':'Haijaidhinishwa';$('liveStatus').textContent=gateway.live?(gateway.max_recipients===1?'LIVE · 1':'LIVE'):'IMEZIMWA';say('gatewayMessage',gateway.max_recipients===1?'DARSMS imeunganishwa. Kikomo cha jaribio: namba moja.':'DARSMS imeunganishwa.');}catch(e){$('balance').textContent='—';$('senderStatus').textContent='Haijathibitishwa';$('liveStatus').textContent='—';say('gatewayMessage',errorText(e),true);}finally{gatewayBusy=false;$('refreshBalance').disabled=false;render();}}
  $('refreshBalance').onclick=refreshBalance;
  $('countButton').onclick=async()=>{
    if(counting||sending)return;clearSelection();const rev=revision,source=$('source').value,filters=selected();counting=true;$('countButton').disabled=true;render();say('recipientMessage','Inahesabu na kuhakiki wapokeaji...');
    try{
      const singleRaw=$('singlePhone').value.trim(), single=normalize(singleRaw);if(singleRaw&&!single)throw new Error('Namba ya simu si sahihi.');
      const rows=[];for(let from=0;;from+=500){const res=await API.listHeslbBeneficiaries({...filters,from,to:from+499});rows.push(...res.data);if(rows.length>MAX)throw new Error('Wapokeaji zaidi ya 5000. Chuja kwa kitivo au mwaka.');if(res.data.length<500)break;}
      const phones=[...new Set(rows.map(r=>normalize(r.phone)).filter(p=>p&&(!single||p===single)))];const verified=[];
      for(let i=0;i<phones.length;i+=BATCH_SIZE){if(rev!==revision)return;const result=await API.smsConsole({action:'check',source,phones:phones.slice(i,i+BATCH_SIZE)});verified.push(...result.phones);}
      if(rev!==revision)return;recipients=[...new Set(verified)];say('recipientMessage',`Wapokeaji halali: ${recipients.length.toLocaleString()} / ${phones.length.toLocaleString()} namba tofauti.`);
      const preview=document.createElement('p');preview.className='muted';preview.textContent=recipients.slice(0,12).map(p=>'••••••'+p.slice(-4)).join(' · ');$('recipientList').replaceChildren(preview);$('recipientList').hidden=!recipients.length;
    }catch(e){if(rev===revision)say('recipientMessage',errorText(e),true);}finally{counting=false;$('countButton').disabled=false;render();}
  };
  $('previewButton').onclick=()=>say('sendMessage',`HAKIKI TU: wapokeaji ${recipients.length}, SMS ${metrics(message()).parts} kwa kila mmoja, jumla ${credits()} credits. Hakuna SMS iliyotumwa.`);
  function progress(n,total){const p=total?Math.round(n*100/total):0;$('progressFill').style.width=p+'%';$('progressBar').setAttribute('aria-valuenow',String(p));}
  $('cancelButton').onclick=()=>{stopped=true;$('cancelButton').disabled=true;};
  $('sendButton').onclick=async()=>{
    if(sending||counting||historyBusy||gatewayBusy||reviewRequired||!valid()||!recipients.length||!gateway?.approved||!gateway.live||credits()>gateway.balance||(gateway.max_recipients===1&&recipients.length!==1))return;
    const phones=[...recipients],text=message(),source=$('source').value,total=credits();
    if(!window.confirm(`Tuma SMS HALISI kutoka RUCUSO kwa namba ${phones.length}? Makadirio ${total} credits. ${source==='register'?'Thibitisha kuwa taarifa hii rasmi imeidhinishwa na ina msingi halali wa kutumwa.':'Wapokeaji ni walioomba vikumbusho vya ada.'}`))return;
    sending=true;stopped=false;reviewRequired=true;fields.forEach(id=>$(id).disabled=true);['countButton','messageInput','templateButton','refreshHistory','refreshBalance'].forEach(id=>$(id).disabled=true);$('cancelButton').hidden=false;$('cancelButton').disabled=false;render();progress(0,phones.length);
    let done=0,accepted=0;
    try{for(let i=0;i<phones.length&&!stopped;i+=gateway.max_recipients){const batch=phones.slice(i,i+gateway.max_recipients),id=crypto.randomUUID();say('sendMessage',`Inatuma kundi ${Math.floor(i/gateway.max_recipients)+1}...`);const result=await API.sendBulkSms(text,batch,source,id);if(result.state!=='accepted'){throw new Error(`Kundi ${id}: ${result.error_code||result.state}. Hakiki DARSMS kabla ya kurudia.`);}accepted+=result.accepted;done+=batch.length;progress(done,phones.length);if(result.accepted!==batch.length){throw new Error(`Kundi ${id}: idadi iliyopokelewa ni tofauti; hakiki DARSMS kabla ya kuendelea.`);}}
      say('sendMessage',`${stopped?'Umesimamisha makundi yanayofuata. ':''}DARSMS imepokea ${accepted} kati ya ${phones.length}. Ripoti ya kufika inapatikana kwenye historia.`);reviewRequired=false;
    }catch(e){say('sendMessage',`Imesimama baada ya DARSMS kupokea ${accepted}. ${errorText(e)} Usitume kampeni tena bila kuhakiki historia na DARSMS.`,true);}
    finally{sending=false;recipients=[];fields.forEach(id=>$(id).disabled=false);$('filterStatus').disabled=$('source').value==='tuition';['countButton','messageInput','templateButton','refreshHistory','refreshBalance'].forEach(id=>$(id).disabled=false);$('cancelButton').hidden=true;$('recipientList').hidden=true;say('recipientMessage',reviewRequired?'Utumaji umefungwa kwa session hii. Hakiki DARSMS kabla ya kufungua ukurasa upya.':'Hesabu wapokeaji tena kwa kampeni mpya.');render();await refreshBalance();await loadHistory();}
  };
  async function loadHistory(){if(historyBusy||sending)return;historyBusy=true;$('refreshHistory').disabled=true;render();try{const data=await API.smsConsole({action:'history'});const rows=data.rows||[];$('historyRows').replaceChildren();for(const row of rows){const tr=document.createElement('tr');const state={accepted:'Imepokelewa',rejected:'Imekataliwa',unknown:'Haijulikani',submitting:'Inasubiri uthibitisho'}[row.state]||row.state;[new Date(row.created_at).toLocaleString('sw-TZ'),row.recipient_count,row.accepted,row.delivered,row.failed,row.pending,state].forEach(v=>{const td=document.createElement('td');td.textContent=String(v);tr.append(td);});const cell=document.createElement('td');if(row.state==='accepted'&&row.pending){const b=document.createElement('button');b.className='sec';b.textContent='Sasisha';b.onclick=async()=>{if(historyBusy||sending)return;historyBusy=true;b.disabled=true;render();try{const result=await API.smsConsole({action:'refresh',id:row.id});say('historyMessage',result.refresh_errors?`Ripoti ${result.refresh_errors} hazijapatikana; jaribu baadaye.`:'Ripoti imesasishwa.');}catch(e){say('historyMessage',errorText(e),true);}finally{historyBusy=false;b.disabled=false;await loadHistory();}};cell.append(b);}else{cell.textContent=row.error_code||'—';}tr.append(cell);$('historyRows').append(tr);}if(!rows.length)say('historyMessage','Hakuna historia mpya.');}catch(e){say('historyMessage',errorText(e),true);}finally{historyBusy=false;$('refreshHistory').disabled=false;render();}}
  $('refreshHistory').onclick=loadHistory;
  render(); await Promise.all([refreshBalance(),loadHistory()]);
})().catch(()=>{const node=document.getElementById('gate');if(node){node.classList.remove('hidden');node.textContent='Imeshindikana kufungua SMS Center. Ingia tena.';}});
