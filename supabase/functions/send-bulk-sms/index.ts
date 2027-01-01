// RUCUSO DARSMS console. All paid operations require a live super-admin session.
import { serve } from "https://deno.land/std@0.203.0/http/server.ts";
import { getSupabase, json, normalizePhone, preflight, readJson } from "../_shared/otp.ts";
import { isResponse, requireSuperAdmin } from "../_shared/admin.ts";
import { darsms, GatewayError, overview } from "../_shared/darsms.ts";
import { feeCampaign } from "../_shared/fee-campaign.ts";
const MAX_RECIPIENTS_PER_CALL = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMINAL = new Set(['DELIVERED','FAILED','REJECTED']);
const STATUS = new Set(['QUEUED','SENT',...TERMINAL]);
const safeHistory = (r: any) => {
  const values = Object.values(r.statuses || {});
  return { id:r.id, source:r.source, state:r.state, recipient_count:r.recipient_count, credits:r.credits, created_at:r.created_at, error_code:r.error_code,
    accepted:values.length, delivered:values.filter(v=>v==='DELIVERED').length,
    failed:values.filter(v=>v==='FAILED'||v==='REJECTED').length,
    pending:values.filter(v=>!TERMINAL.has(String(v))).length, refreshed_at:r.refreshed_at };
};
function fail(req: Request, code: string, status = 400) { return json(req, { error: code }, status); }
// Phone numbers in the HESLB register are stored in +255 form; tuition consent
// records use local 0 form. Require a matching index AND phone for reminders.
async function eligible(db: any, phones: string[], source: string) {
  const {data: known, error} = await db.from('heslb_beneficiaries').select('phone,index_number,status').in('phone', phones);
  if (error) throw new GatewayError('DATABASE_ERROR');
  if (source === 'register') return phones.filter(p=>known.some((r:any)=>r.phone===p));
  const local = phones.map(p=>'0'+p.slice(4));
  const {data: consent,error: ce} = await db.from('tuition_signing_contacts').select('phone,index_number').eq('sms_consent',true).in('phone',local);
  if (ce) throw new GatewayError('DATABASE_ERROR');
  const keys = new Set(consent.map((r:any)=>`${r.index_number}|${normalizePhone(r.phone)}`));
  return phones.filter(p=>known.some((r:any)=>r.phone===p&&r.status==='active'&&keys.has(`${r.index_number}|${p}`)));
}
serve(async (req: Request) => {
  const early = preflight(req); if (early) return early;
  try {
    const db = getSupabase();
    const auth = await requireSuperAdmin(req, db);
    if (isResponse(auth)) return auth;
    const owner = Deno.env.get('DARSMS_ADMIN_ID')?.trim();
    if (owner && auth.id !== owner) return fail(req,'FORBIDDEN_NOT_SUPER_ADMIN',403);
    const body = await readJson(req);
    if (typeof body.action === 'string' && body.action.startsWith('fee_')) {
      if (!owner) return fail(req,'FORBIDDEN_NOT_SUPER_ADMIN',403);
      return await feeCampaign(req,db,auth,body);
    }
    if (body.action === 'overview') return json(req, await overview());
    if (body.action === 'history') {
      const {data,error} = await db.from('rucuso_sms_batches').select('*').eq('actor_id',auth.id).order('created_at',{ascending:false}).limit(50);
      if (error) return fail(req,'DATABASE_ERROR',500);
      return json(req,{ rows:data.map(safeHistory) });
    }
    if (body.action === 'refresh') {
      if (typeof body.id !== 'string'||!UUID.test(body.id)) return fail(req,'INVALID_REQUEST');
      const {data: row,error} = await db.from('rucuso_sms_batches').select('*').eq('id',body.id).eq('actor_id',auth.id).maybeSingle();
      if(error||!row) return fail(req,'NOT_FOUND',404);
      if(row.state !== 'accepted') return json(req,safeHistory(row));
      if(row.refreshed_at && Date.now()-Date.parse(row.refreshed_at)<60000) return fail(req,'REFRESH_COOLDOWN',429);
      const now = new Date().toISOString();
      // Claim refresh atomically; avoid concurrent calls for the same batch.
      let claim = db.from('rucuso_sms_batches').update({refreshed_at:now}).eq('id',row.id).eq('actor_id',auth.id);
      claim = row.refreshed_at ? claim.eq('refreshed_at',row.refreshed_at) : claim.is('refreshed_at',null);
      const {data: claimed,error: claimError} = await claim.select('id').maybeSingle();
      if(claimError||!claimed) return fail(req,'REFRESH_COOLDOWN',429);
      const statuses: Record<string,string> = {...row.statuses};
      const pending = Object.keys(statuses).filter(k=>!TERMINAL.has(statuses[k]));
      let errors=0;
      for(let i=0;i<pending.length;i+=10) await Promise.all(pending.slice(i,i+10).map(async id=>{
        try {const data=await darsms(`sms/status/${encodeURIComponent(id)}`);const status=String(data?.status||'').toUpperCase();if(STATUS.has(status)) statuses[id]=status;else errors++;}catch{errors++;}
      }));
      const {error: updateError}=await db.from('rucuso_sms_batches').update({statuses}).eq('id',row.id).eq('actor_id',auth.id);
      if(updateError) return fail(req,'DATABASE_ERROR',500);
      return json(req,{...safeHistory({...row,statuses,refreshed_at:now}),refresh_errors:errors});
    }
    // Legacy history/refresh remain available. All new sends use the student CSV route.
    if (body.action === 'send') return fail(req,'USE_STUDENT_CSV_CAMPAIGN',403);
    if (body.action !== 'check') return fail(req,'INVALID_REQUEST');
    const source=body.source;
    if(source!=='tuition'&&source!=='register') return fail(req,'INVALID_SOURCE');
    const raw=Array.isArray(body.phones)?body.phones:[];
    if(!raw.length||raw.length>MAX_RECIPIENTS_PER_CALL) return fail(req,'INVALID_RECIPIENTS');
    const phones=[...new Set<string>(raw.map(normalizePhone).filter((p: string|null):p is string=>!!p&&/^\+255[678]\d{8}$/.test(p)))].sort();
    if(!phones.length) return fail(req,'INVALID_RECIPIENTS');
    return json(req,{phones:await eligible(db,phones,source)});
  } catch(e) { return fail(req,e instanceof GatewayError?e.code:'INTERNAL_ERROR',502); }
});
