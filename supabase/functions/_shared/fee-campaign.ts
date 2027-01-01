import { darsms, GatewayError, messageIds, overview, SENDER, smsMetrics } from './darsms.ts';
import { normalizePhone, json } from './otp.ts';
export const TEMPLATE='Ndugu {NAME}, Rais wa RUCUSO anakukumbusha kulipa ada na bima kabla ya 05/01/2027 na kuhakikisha umesajiliwa SIMS ili kuepuka penalty.';
const REG=/^RU\/[A-Z0-9-]+\/(2023|2024|2025)\/[0-9]{1,8}$/;
const phone=(p:unknown)=>{const n=normalizePhone(p);return n&&/^\+255[678]\d{8}$/.test(n)?n:null;};
const first=(n:string)=>n.trim().split(/\s+/)[0];
const clean=(v:unknown)=>String(v??'').trim().toUpperCase();
const hash=async(p:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('fee-2027-01-05:'+p))),b=>b.toString(16).padStart(2,'0')).join('');
const err=(req:Request,e:string,s=400)=>json(req,{error:e},s);
export function personalized(template:string,name:string){return template.replace(/\{NAME\}/g,()=>first(name)).trim();}
async function leaders(db:any){
  const [a,b]=await Promise.all([
    db.from('leaders').select('id,full_name,position,phone_public,phone_private').eq('active',true).order('full_name'),
    db.from('parliament_members').select('id,full_name,position,phone,contact_public').eq('active',true).order('full_name')]);
  if(a.error||b.error)throw new GatewayError('DATABASE_ERROR');
  // Private role contacts are read only on this authenticated, owner-restricted route.
  // Admin must explicitly confirm authorization for operational notices before loading.
  const raw=[...a.data.map((r:any)=>({...r,phone:phone(r.phone_public)||phone(r.phone_private),kind:'leader'})),...b.data.map((r:any)=>({...r,phone:phone(r.phone),kind:'leader'}))];
  const names=new Map<string,any>();
  for(const r of raw){const key=clean(r.full_name).replace(/\s+/g,' ');const old=names.get(key);if(!old||(!old.phone&&r.phone))names.set(key,r);}
  const seen=new Set<string>();const valid:any[]=[],missing:any[]=[];
  for(const r of names.values()){const item={kind:'leader',name:r.full_name,role:r.position||'Mbunge',phone:r.phone};if(!r.phone||seen.has(r.phone))missing.push({...item,phone:null,reason:r.phone?'Namba imetumika na kiongozi mwingine':'Hakuna namba halali'});else{seen.add(r.phone);valid.push(item);}}
  return {valid,missing};
}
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
  if(body.action==='fee_leaders'){
    if(body.authorized!==true)return err(req,'CONFIRM_REQUIRED');
    const data=await leaders(db);return json(req,{rows:data.valid,missing:data.missing});
  }
  if(body.action==='fee_check'){
    if(!Array.isArray(body.rows)||body.rows.length>100)return err(req,'INVALID_RECIPIENTS');
    return json(req,{rows:await students(db,body.rows)});
  }
  if(body.action==='fee_history'){
    const {data,error}=await db.from('rucuso_fee_campaign').select('recipient_hash,kind,state,provider_id,created_at').eq('actor_id',auth.id).order('created_at',{ascending:false}).limit(990);
    if(error)return err(req,'DATABASE_ERROR',500);return json(req,{rows:data});
  }
  if(body.action==='fee_status'){
    if(typeof body.hash!=='string'||!/^[a-f0-9]{64}$/.test(body.hash))return err(req,'INVALID_REQUEST');
    const {data,error}=await db.from('rucuso_fee_campaign').select('provider_id,state').eq('recipient_hash',body.hash).eq('actor_id',auth.id).maybeSingle();
    if(error||!data)return err(req,'NOT_FOUND',404);if(!data.provider_id)return json(req,{status:data.state});
    const status=await darsms('sms/status/'+encodeURIComponent(data.provider_id));return json(req,{status:String(status?.status||'UNKNOWN')});
  }
  if(body.action!=='fee_send'||body.confirm!==true||body.authorized!==true)return err(req,'CONFIRM_REQUIRED');
  const p=phone(body.row?.phone),kind=body.row?.kind;if(!p||!['leader','student'].includes(kind))return err(req,'INVALID_RECIPIENTS');
  const roster=kind==='leader'?(await leaders(db)).valid:await students(db,[body.row]);
  const row=roster.find((r:any)=>r.phone===p);if(!row)return err(req,'RECIPIENTS_CHANGED',409);
  const template=typeof body.template==='string'?body.template.trim():'';
  if(!template.includes('{NAME}')||template.length>160)return err(req,'INVALID_MESSAGE');
  const message=personalized(template,row.name);if(smsMetrics(message).parts!==1||/[\u0000-\u001f\u007f]/.test(message))return err(req,'INVALID_MESSAGE');
  const h=await hash(p);
  const existing=await db.from('rucuso_fee_campaign').select('state').eq('recipient_hash',h).maybeSingle();
  if(existing.error)return err(req,'DATABASE_ERROR',500);if(existing.data)return json(req,{state:existing.data.state,duplicate:true});
  const live=await overview();if(!live.live||Deno.env.get('DARSMS_FEE_CAMPAIGN_ENABLED')!=='true')return err(req,'LIVE_DISABLED',403);
  if(!live.approved)return err(req,'SENDER_NOT_APPROVED',409);
  const {data:claim,error}=await db.rpc('claim_rucuso_fee_recipient',{p_hash:h,p_actor:auth.id,p_kind:kind,p_balance:live.balance});
  if(error)return err(req,'DATABASE_ERROR',500);if(claim!=='claimed')return ['limit','reserve'].includes(claim)?err(req,'CAMPAIGN_LIMIT_OR_RESERVE',409):claim==='busy'?err(req,'SUBMISSION_UNKNOWN',409):json(req,{state:claim,duplicate:true});
  let state='unknown',provider_id:string|null=null;
  try{const result=await darsms('sms/send',{senderId:SENDER,to:[p.slice(1)],message});const ids=messageIds(result,1);if(ids.length!==1)throw new GatewayError('DARSMS_BAD_RESPONSE',true);provider_id=ids[0];state='accepted';}catch(e){state=e instanceof GatewayError&&!e.ambiguous?'rejected':'unknown';}
  const saved=await db.from('rucuso_fee_campaign').update({state,provider_id}).eq('recipient_hash',h);
  if(saved.error)return err(req,'SUBMISSION_UNKNOWN',503);
  return json(req,{state,duplicate:false});
}
