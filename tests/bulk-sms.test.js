const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

test("bulk SMS reuses one provider module and reads credentials from secrets only", () => {
  const sms = read("supabase/functions/_shared/sms.ts");
  assert.match(sms, /api\.beem\.africa\/v1\/sms/);
  assert.match(sms, /api\.africastalking\.com\/version1\/messaging/);
  assert.match(sms, /Deno\.env\.get\("SMS_API_KEY"\)/);
  assert.match(sms, /Deno\.env\.get\("SMS_SENDER_ID"\)/);
  assert.match(sms, /export const MAX_BULK_MESSAGE_CHARS/);
  assert.match(sms, /export async function sendSms/);
  // No hard-coded credential-shaped value anywhere in the module.
  assert.doesNotMatch(sms, /authorization["'\s:]+["'`][A-Za-z0-9+/=_-]{20,}/i);

  // The OTP function must keep its own copy: its test rewrites that file's
  // imports, so routing it through this shared module would break the loader.
  const otp = read("supabase/functions/send-otp/index.ts");
  assert.doesNotMatch(otp, /_shared\/sms\.ts/);
});

test("requireHeslbManager mirrors is_heslb_manager() for the service-role path", () => {
  const admin = read("supabase/functions/_shared/admin.ts");
  assert.match(admin, /export async function requireHeslbManager/);
  assert.match(admin, /profile\.role === "super_admin"/);
  assert.match(admin, /profile\.role !== "leader" && profile\.role !== "admin"/);
  assert.match(admin, /manage_heslb_beneficiaries/);
  assert.match(admin, /ministry_id/);
  // The same normalized names the SQL function accepts.
  assert.match(admin, /mikoponauwezeshaji/);
  assert.match(admin, /wizarayamikoponauwezeshaji/);
  assert.match(admin, /loansandempowerment/);
  assert.match(admin, /\.replace\(\/\[\^a-z0-9\]\/g, ""\)/);
});

test("DARSMS endpoint is super-admin only and checks registered recipients", () => {
  const edge = read("supabase/functions/send-bulk-sms/index.ts");
  assert.match(edge, /await requireSuperAdmin\(req, db\)/);
  assert.ok(edge.indexOf("await requireSuperAdmin") < edge.indexOf("await overview()"));
  assert.match(edge, /DARSMS_ADMIN_ID/);
  assert.match(edge, /heslb_beneficiaries/);
  assert.match(edge, /tuition_signing_contacts/);
  assert.match(edge, /sms_consent/);
  assert.match(edge, /metrics.parts>3/);
  assert.match(edge, /live.balance<credits/);
  assert.match(edge, /!live.live/);
  assert.ok(edge.indexOf(".insert(record)") < edge.indexOf("await darsms('sms/send'"));
  const migration=read("supabase/migrations/042_darsms_batches.sql");
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public.rucuso_sms_batches from public, anon, authenticated/);
  assert.match(migration, /rucuso_sms_unresolved/);
});

test("DARSMS browser console does not hold provider credentials", () => {
  const api=read("supabase/supabase-client.js");
  const page=read("admin/sms/index.html");
  const js=read("js/admin-sms-darsms.js");
  assert.match(api,/functions\.invoke\("send-bulk-sms"/);
  assert.match(page,/admin-sms-darsms\.js/);
  assert.match(js,/requireRole\(\['super_admin'\]/);
  assert.match(js,/API\.sendBulkSms/);
  assert.match(js,/action:'check'/);
  assert.doesNotMatch(page+js+api,/X-API-Key|dev\.darsms\.co\.tz/);
});

test("leadership directory: banded rows for non-ministry tiers, ministries grouped in columns", () => {
  const app = read("js/app.js");
  assert.doesNotMatch(app, /leadcolumns|leadcol__/);
  assert.match(app, /class="leadertier"/);
  assert.match(app, /class="leadertier__title"/);
  assert.match(app, /class="leadgrid"/);
  // Ministry posts collapse into one column per ministry, ordered
  // Waziri -> Naibu Wizara -> Katibu wa Wizara.
  assert.match(app, /class="ministrygrid"/);
  assert.match(app, /class="ministrycol"/);
  assert.match(app, /class="ministrycol__name"/);
  assert.match(app, /minister: 1, deputy_minister: 2, ministry_secretary: 3/);
  assert.match(app, /Mawaziri, Manaibu na Makatibu wa Wizara/);

  const html = read("index.html");
  assert.match(html, /class="leaderrows" id="leaderGrid"/);
  assert.doesNotMatch(html, /class="leadcolumns"|class="leadgrid"/);

  const css = read("css/portal.css");
  assert.match(css, /\.leadgrid\s*\{[^}]*display:\s*flex/s);
  assert.match(css, /\.leadgrid\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(css, /\.leadertier\b/);
  assert.match(css, /\.ministrygrid\s*\{[^}]*display:\s*grid/s);
  assert.match(css, /\.ministrycol\b/);
  assert.doesNotMatch(css, /\.leadcolumns|\.leadcol__/);
});

test("migration 016 splits the bands and seeds the ministry secretary post", () => {
  const sql = read("supabase/migrations/016_leadership_row_bands.sql");
  for (const tier of ["ministers", "deputy_ministers", "secretaries"]) {
    assert.ok(sql.includes(`'${tier}'`), `${tier} band missing`);
  }
  assert.match(sql, /'ministry_secretary'/);
  assert.match(sql, /Katibu wa Wizara/);
  assert.match(sql, /ministry_required/);
  assert.match(sql, /set tier_key = 'ministers'/);
  assert.match(sql, /set tier_key = 'deputy_ministers'/);
  assert.match(sql, /delete from public\.leadership_tiers/);

  // Deputy Speaker sits in the top band, right after the Speaker.
  assert.match(sql, /'deputy_speaker'/);
  assert.match(sql, /Naibu Spika/);
  assert.match(sql, /set rank = 8\s+where key = 'prime_minister_secretary'/);

  // The other posts the admin form can choose but 013 never seeded.
  for (const key of ["attorney_general", "deputy_attorney_general", "presidential_advisor"]) {
    assert.match(sql, new RegExp(`'${key}'`), `${key} not seeded`);
  }

  // The admin form's existing option key must match the one seeded here, or a
  // super admin choosing "Katibu wa Wizara" would still fail the foreign key.
  const page = read("admin/leaders/index.html");
  assert.match(page, /value="ministry_secretary"/);
  // 'speaker' is seeded by 013; the form just has to offer it, plus Naibu Spika.
  assert.match(page, /value="speaker"/);
  assert.match(page, /value="deputy_speaker"/);
});
