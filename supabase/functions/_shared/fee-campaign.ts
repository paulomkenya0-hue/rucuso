import { darsms, GatewayError, messageIds, overview, SENDER, smsMetrics } from './darsms.ts';
import { normalizePhone, json } from './otp.ts';
export const TEMPLATE='Ndg {NAME}, Rais wa RUCUSO anakukumbusha kulipa ADA/DIRECT COST na BIMA kabla ya 05/01/2027 kuepuka PENALTY. Ada iliyorudi HESLB: mtajulishwa.';
const REG=/^RU\/[A-Z0-9-]+\/(2023|2024|2025|2026)\/[0-9]{1,8}$/;
const phone=(p:unknown)=>{const n=normalizePhone(p);return n&&/^\+255[678]\d{8}$/.test(n)?n:null;};
const first=(n:string)=>n.trim().split(/\s+/)[0];
const clean=(v:unknown)=>String(v??'').trim().toUpperCase();
const hash=async(p:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('fee-2027-01-05:'+p))),b=>b.toString(16).padStart(2,'0')).join('');
const err=(req:Request,e:string,s=400)=>json(req,{error:e},s);
export function personalized(template:string,name:string){return template.replace(/\{NAME\}/g,()=>first(name)).trim();}
async function students(db:any,raw:any[]){
  const wanted=raw.filter(r=>REG.test(clean(r?.reg))&&phone(r?.phone)&&typeof r?.index==='string');
  const nums=[...new Set(wanted.map(r=>phone(r.phone)!))];if(!nums.length)return [];
  const [a,b]=await Promise.all([
    db.from('tuition_signing_contacts').select('full_name,registration_number,index_number,phone').eq('sms_consent',true).in('phone',nums.map(p=>'0'+p.slice(4))),
    db.from('heslb_beneficiaries').select('phone,index_number').eq('status','active').in('phone',nums)]);
  if(a.error||b.error)throw new GatewayError('DATABASE_ERROR');
  const keys=new Set(b.data.map((r:any)=>`${clean(r.index_number)}|${phone(r.phone)}`));
  const map=new Map(a.data.map((r:any)=>[`${clean(r.registration_number)}|${clean(r.index_number)}|${phone(r.phone)}`,r]));
  const result:any[]=[],seen=new Set();for(const r of wanted){const p=phone(r.phone)!;const c:any=map.get(`${clean(r.reg)}|${clean(r.index)}|${p}`);if(c&&keys.has(`${clean(c.index_number)}|${p}`)&&!seen.has(p)){seen.add(p);result.push({kind:'student',name:c.full_name,reg:c.registration_number,index:c.index_number,phone:p});}}
  return result;
}
export async function feeCampaign(req:Request,db:any,auth:{id:string},body:any){
  if(body.action==='fee_check'){
    if(!Array.isArray(body.rows)||body.rows.length>100)return err(req,'INVALID_RECIPIENTS');
    return json(req,{rows:await students(db,body.rows)});
  }
  if(body.action==='fee_history'){
    // Page through the entire existing ledger. PostgREST may cap each response.
    // Stable primary-key cursor; the recipient hash is unchanged from round one.
    const rows:any[]=[];
    let cursor:string|null=null;
    while(true){
      let query=db.from('rucuso_fee_campaign').select('recipient_hash,kind,state,provider_id,created_at').eq('actor_id',auth.id).order('recipient_hash',{ascending:true}).limit(500);
      if(cursor!==null)query=query.gt('recipient_hash',cursor);
      const {data,error}=await query;
      if(error||!Array.isArray(data))return err(req,'DATABASE_ERROR',500);
      if(!data.length)break;
      const next=data[data.length-1]?.recipient_hash;
      if(typeof next!=='string'||(cursor!==null&&next<=cursor))return err(req,'DATABASE_ERROR',500);
      rows.push(...data);cursor=next;
    }
    rows.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
    const legacy=await db.from('rucuso_sms_batches').select('id,recipient_count,state,created_at').eq('actor_id',auth.id).in('state',['unknown','submitting']);
    if(legacy.error)return err(req,'DATABASE_ERROR',500);
    return json(req,{rows,unresolved:legacy.data,live_enabled:Deno.env.get('DARSMS_LIVE_ENABLED')==='true',fee_enabled:Deno.env.get('DARSMS_FEE_CAMPAIGN_ENABLED')==='true'});
  }
  // Reconcile an old single-recipient submission without posting a new SMS.
  // Admin must match the exact original message, provider ID and delivery report.
  if(body.action==='fee_reconcile'){
    if(body.confirm!==true||typeof body.id!=='string'||!/^[a-f0-9-]{36}$/i.test(body.id)||typeof body.provider_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(body.provider_id)||typeof body.message!=='string'||body.message.length>480)return err(req,'INVALID_REQUEST');
    const {data:old,error}=await db.from('rucuso_sms_batches').select('*').eq('id',body.id).eq('actor_id',auth.id).maybeSingle();
    if(error)return err(req,'DATABASE_ERROR',500);if(!old||old.recipient_count!==1||old.state!=='unknown')return err(req,'RECONCILE_SINGLE_UNKNOWN_ONLY',409);
    const report=await darsms('sms/status/'+encodeURIComponent(body.provider_id));
    const p=phone(report?.recipientPhone??report?.recipient_phone??report?.phone);
    const state=String(report?.status??'').toUpperCase();
    const sent=Date.parse(report?.sentAt??report?.sent_at??report?.deliveredAt??report?.delivered_at??'');
    if(!p||state!=='DELIVERED'||!Number.isFinite(sent)||sent<Date.parse(old.created_at)-60000||sent>Date.parse(old.created_at)+86400000)return err(req,'REPORT_NOT_MATCHED',409);
    const payloadHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([old.source,body.message.trim(),[p]])))),b=>b.toString(16).padStart(2,'0')).join('');
    if(payloadHash!==old.payload_hash)return err(req,'ORIGINAL_MESSAGE_OR_RECIPIENT_MISMATCH',409);
    const prior=await db.from('rucuso_sms_batches').select('id').contains('statuses',{[body.provider_id]:'DELIVERED'}).neq('id',old.id).limit(1);
    if(prior.error||prior.data?.length)return err(req,'REPORT_ALREADY_USED',409);
    const h=await hash(p);
    const claim=await db.from('rucuso_fee_campaign').insert({recipient_hash:h,actor_id:auth.id,kind:'student',state:'accepted',provider_id:body.provider_id});
    if(claim.error){if(claim.error.code!=='23505')return err(req,'DATABASE_ERROR',500);const previous=await db.from('rucuso_fee_campaign').select('provider_id,state,actor_id').eq('recipient_hash',h).maybeSingle();if(previous.error||previous.data?.provider_id!==body.provider_id||previous.data?.state!=='accepted'||previous.data?.actor_id!==auth.id)return err(req,'REPORT_ALREADY_USED',409);}
    const saved=await db.from('rucuso_sms_batches').update({state:'accepted',statuses:{[body.provider_id]:'DELIVERED'},error_code:null,refreshed_at:new Date().toISOString()}).eq('id',old.id).eq('state','unknown').select('id').maybeSingle();
    if(saved.error||!saved.data)return err(req,'DATABASE_ERROR',500);
    return json(req,{state:'accepted',status:'DELIVERED'});
  }
  if(body.action==='fee_status'){
    if(typeof body.hash!=='string'||!/^[a-f0-9]{64}$/.test(body.hash))return err(req,'INVALID_REQUEST');
    const {data,error}=await db.from('rucuso_fee_campaign').select('provider_id,state').eq('recipient_hash',body.hash).eq('actor_id',auth.id).maybeSingle();
    if(error||!data)return err(req,'NOT_FOUND',404);if(!data.provider_id)return json(req,{status:data.state});
    const status=await darsms('sms/status/'+encodeURIComponent(data.provider_id));return json(req,{status:String(status?.status||'UNKNOWN')});
  }
  if(body.action!=='fee_send'||body.confirm!==true||body.authorized!==true)return err(req,'CONFIRM_REQUIRED');
  const p=phone(body.row?.phone),kind=body.row?.kind;if(!p||kind!=='student')return err(req,'INVALID_RECIPIENTS');
  const roster=await students(db,[body.row]);
  const row=roster.find((r:any)=>r.phone===p);if(!row)return err(req,'RECIPIENTS_CHANGED',409);
  const template=typeof body.template==='string'?body.template.trim():'';
  if(!template.includes('{NAME}')||template.length>160)return err(req,'INVALID_MESSAGE');
  const message=personalized(template,row.name);if(smsMetrics(message).parts!==1||/[\u0000-\u001f\u007f]/.test(message))return err(req,'INVALID_MESSAGE');
  const h=await hash(p);
  const existing=await db.from('rucuso_fee_campaign').select('state').eq('recipient_hash',h).maybeSingle();
  if(existing.error)return err(req,'DATABASE_ERROR',500);if(existing.data)return json(req,{state:existing.data.state,duplicate:true});
  // Legacy bulk attempts may not identify individual recipients; keep their global safety gate.
  // Fee-campaign attempts are isolated by recipient_hash in the atomic claim RPC.
  const pending=await db.from('rucuso_sms_batches').select('id').eq('actor_id',auth.id).in('state',['unknown','submitting']).limit(1);if(pending.error)return err(req,'DATABASE_ERROR',500);if(pending.data?.length)return err(req,'PREVIOUS_SUBMISSION_UNKNOWN',409);
  const live=await overview();if(!live.live||Deno.env.get('DARSMS_FEE_CAMPAIGN_ENABLED')!=='true')return err(req,'LIVE_DISABLED',403);
  if(!live.approved)return err(req,'SENDER_NOT_APPROVED',409);
  const {data:claim,error}=await db.rpc('claim_rucuso_fee_recipient',{p_hash:h,p_actor:auth.id,p_kind:kind,p_balance:live.balance});
  if(error)return err(req,'DATABASE_ERROR',500);if(claim!=='claimed')return ['limit','reserve'].includes(claim)?err(req,'CAMPAIGN_LIMIT_OR_RESERVE',409):claim==='busy'?err(req,'SUBMISSION_UNKNOWN',409):json(req,{state:claim,duplicate:true});
  let state='unknown',provider_id:string|null=null,error_code:string|null=null;
  try{const result=await darsms('sms/send',{senderId:SENDER,to:[p.slice(1)],message});const ids=messageIds(result,1);if(ids.length!==1)throw new GatewayError('DARSMS_BAD_RESPONSE',true);provider_id=ids[0];state='accepted';}catch(e){state=e instanceof GatewayError&&!e.ambiguous?'rejected':'unknown';error_code=e instanceof GatewayError?e.code:'DARSMS_UNKNOWN';console.warn('Fee submission outcome', {state,code:error_code});}
  const saved=await db.from('rucuso_fee_campaign').update({state,provider_id}).eq('recipient_hash',h);
  if(saved.error)return err(req,'SUBMISSION_UNKNOWN',503);
  return json(req,{state,duplicate:false,error_code});
}
