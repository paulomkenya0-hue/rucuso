// DARSMS is isolated from OTP credentials. No provider payloads are logged.
const BASE = 'https://dev.darsms.co.tz/api/v1/integrations';
export const SENDER = 'RUCUSO';
const BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const EXT = '^{}\\[~]|€\f';
export function smsMetrics(message: string) {
  const chars = [...message];
  const unicode = chars.some(c => !BASIC.includes(c) && !EXT.includes(c));
  const units = unicode ? message.length : chars.reduce((n,c) => n + (EXT.includes(c) ? 2 : 1), 0);
  const single = unicode ? 70 : 160, multi = unicode ? 67 : 153;
  // Do not split escape sequences or UTF-16 surrogate pairs across parts.
  let parts = units ? 1 : 0;
  if (units > single) {
    let used = 0;
    for (const c of chars) {
      const size = unicode ? c.length : EXT.includes(c) ? 2 : 1;
      if (used + size > multi) { parts++; used = 0; }
      used += size;
    }
  }
  return { encoding: unicode ? 'Unicode' : 'GSM-7', units, parts };
}
export class GatewayError extends Error {
  constructor(public code: string, public ambiguous = false) { super(code); }
}
export async function darsms(path: string, payload?: object): Promise<any> {
  const key = Deno.env.get('DARSMS_API_KEY')?.trim();
  if (!key) throw new GatewayError('SMS_PROVIDER_NOT_CONFIGURED');
  let res: Response;
  try {
    res = await fetch(`${BASE}/${path}`, {
      method: payload ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'X-API-Key': key, Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
  } catch { throw new GatewayError('DARSMS_NETWORK_ERROR', !!payload); }
  let body: any;
  try { body = await res.json(); } catch { console.warn('DARSMS response not JSON', { path: payload ? 'sms/send' : 'read', status: res.status }); throw new GatewayError('DARSMS_BAD_RESPONSE', !!payload); }
  if (!res.ok || body?.success !== true) {
    const code = res.status === 401 || res.status === 403 ? 'DARSMS_AUTH_ERROR' : res.status === 429 ? 'DARSMS_RATE_LIMIT' : 'DARSMS_REQUEST_FAILED';
    throw new GatewayError(code, !!payload && (res.status >= 500 || res.ok));
  }
  return body.data ?? (path === 'sms/send' ? body : undefined);
}
export function maxRecipients() {
  const n = Number(Deno.env.get('DARSMS_MAX_BATCH_RECIPIENTS') ?? '1');
  return Number.isSafeInteger(n) && n >= 1 && n <= 100 ? n : 1;
}
export async function overview() {
  const [balance, senders] = await Promise.all([darsms('balance'), darsms('sender-ids')]);
  const credits = balance?.sms_balance;
  if (typeof credits !== 'number' || !Number.isSafeInteger(credits) || credits < 0 || !Array.isArray(senders)) throw new GatewayError('DARSMS_BAD_RESPONSE');
  return { balance: credits, sender: SENDER, approved: senders.some(s => (s?.sender_id ?? s?.senderId) === SENDER && s?.status === 'APPROVED'), live: Deno.env.get('DARSMS_LIVE_ENABLED') === 'true', max_recipients: maxRecipients() };
}
// Accept the documented camelCase and the snake_case variant. Never invent IDs.
export function messageIds(data: any, expected: number): string[] {
  const raw = data?.messageIds ?? data?.message_ids ?? (expected === 1 && (data?.messageId ?? data?.message_id) ? [data.messageId ?? data.message_id] : undefined);
  const ids = Array.isArray(raw) ? raw : [];
  if (!Number.isSafeInteger(expected) || expected < 1 || ids.length !== expected || ids.some((id: unknown) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) || new Set(ids).size !== ids.length) {
    // No provider body, phone, key or message content in logs.
    console.warn('DARSMS send response shape mismatch', { camel: Array.isArray(data?.messageIds), snake: Array.isArray(data?.message_ids), count: ids.length, expected, queued: typeof data?.queued === 'number' ? data.queued : null });
    throw new GatewayError('DARSMS_BAD_RESPONSE', true);
  }
  return ids;
}
