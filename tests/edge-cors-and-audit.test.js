// CORS allowlist, the AI rate-limit salt, and the bulk export/import audit.
//
// Three things were changed in this pass and all three are the kind of change
// that silently regresses: a CORS helper that "temporarily" goes back to
// echoing, a salt that quietly grows a default again, and an audit call that
// gets deleted from one exporter while the others keep theirs. The tests below
// therefore run corsHeaders() for real, not just read its source.
//
//   node tests/edge-cors-and-audit.test.js

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { stripTypeScriptTypes } = require("node:module");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let checks = 0;
function ok(value, message) {
  checks++;
  assert.ok(value, message);
}

// ---------- 1. corsHeaders() actually runs ----------

function loadCors(env) {
  const source = read("supabase/functions/_shared/otp.ts")
    .replace(/^import .*;\n/gm, "")
    .replace(/^export /gm, "");
  const ctx = {
    Request,
    Response,
    console,
    crypto: require("node:crypto").webcrypto,
    Deno: { env: { get: (name) => (name in env ? env[name] : null) } },
  };
  vm.createContext(ctx);
  vm.runInContext(stripTypeScriptTypes(source), ctx);
  return ctx.corsHeaders;
}

function header(headers, name) {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

(async () => {
  const corsHeaders = loadCors({});

  // Production origins are echoed back, exactly.
  for (const origin of ["https://rucuso.online", "https://www.rucuso.online"]) {
    const h = corsHeaders(new Request("https://edge.test", { headers: { origin } }));
    assert.equal(header(h, "access-control-allow-origin"), origin, origin + " is allowed");
    assert.equal(header(h, "vary"), "Origin", "the cache key must vary on Origin");
    ok(true, origin);
  }

  // Localhost is documented in the source but is NOT enabled by default: a
  // deployed function must never answer a localhost page just because the
  // file mentions port 8000. It takes an explicit development switch.
  for (const origin of ["http://localhost:8000", "http://127.0.0.1:8000"]) {
    const h = corsHeaders(new Request("https://edge.test", { headers: { origin } }));
    assert.equal(
      header(h, "access-control-allow-origin"),
      undefined,
      origin + " must be off until development is opted into",
    );
    ok(true, "localhost off by default: " + origin);
  }

  // …and CORS_DEV_ORIGINS alone does not switch localhost on either — the two
  // dev controls are independent, so opening one dev port never opens all of
  // them.
  const devOnly = loadCors({ CORS_DEV_ORIGINS: "http://localhost:5173" });
  assert.equal(
    header(
      devOnly(new Request("https://edge.test", { headers: { origin: "http://localhost:8000" } })),
      "access-control-allow-origin",
    ),
    undefined,
    "CORS_DEV_ORIGINS must not silently enable localhost:8000",
  );
  ok(true, "CORS_DEV_ORIGINS does not imply localhost");

  // The documented local workflow, enabled the explicit way.
  const withLocalhost = loadCors({ CORS_ALLOW_LOCALHOST: "true" });
  for (const origin of ["http://localhost:8000", "http://127.0.0.1:8000"]) {
    const h = withLocalhost(new Request("https://edge.test", { headers: { origin } }));
    assert.equal(header(h, "access-control-allow-origin"), origin, origin + " with the dev switch");
    ok(true, "localhost on with CORS_ALLOW_LOCALHOST: " + origin);
  }
  // The switch is a flag, not a wildcard: production origins still work and
  // arbitrary origins are still refused while it is on.
  assert.equal(
    header(
      withLocalhost(new Request("https://edge.test", { headers: { origin: "https://evil.example" } })),
      "access-control-allow-origin",
    ),
    undefined,
  );
  ok(true, "the dev switch does not open everything");

  // Everything else gets no Access-Control-Allow-Origin at all. Not a wildcard,
  // not an echo — the header is simply absent, so the browser keeps the body.
  const rejected = [
    "https://evil.example",
    "https://rucuso.online.evil.example",
    "http://rucuso.online",          // scheme matters
    "https://rucuso.online:8443",    // so does the port
    "null",                          // file:// pages and sandboxed iframes
    "https://supabase.com",          // the dashboard is not a browser origin we serve
    "",
  ];
  for (const origin of rejected) {
    const h = corsHeaders(
      new Request("https://edge.test", { headers: origin ? { origin } : {} }),
    );
    assert.equal(
      header(h, "access-control-allow-origin"),
      undefined,
      "origin " + JSON.stringify(origin) + " must not be echoed",
    );
    ok(true, "rejected " + JSON.stringify(origin));
  }

  // A request with no Origin at all (curl, server code, the function tester)
  // is not doing CORS. It must not receive an echo either.
  const noOrigin = corsHeaders(new Request("https://edge.test"));
  assert.equal(header(noOrigin, "access-control-allow-origin"), undefined);
  assert.equal(header(noOrigin, "vary"), "Origin");
  ok(true, "no Origin header");

  // Preflight and the method/header set are unchanged.
  const withOrigin = corsHeaders(
    new Request("https://edge.test", { headers: { origin: "https://rucuso.online" } }),
  );
  assert.equal(header(withOrigin, "access-control-allow-methods"), "POST, OPTIONS");
  assert.match(header(withOrigin, "access-control-allow-headers"), /apikey/);
  ok(true, "preflight headers unchanged");

  // Extra development origins are opt-in through a secret, never a code edit.
  const withDev = loadCors({ CORS_DEV_ORIGINS: "https://preview123.github.io, http://localhost:5173" });
  for (const origin of ["https://preview123.github.io", "http://localhost:5173"]) {
    const h = withDev(new Request("https://edge.test", { headers: { origin } }));
    assert.equal(header(h, "access-control-allow-origin"), origin, origin + " from CORS_DEV_ORIGINS");
    ok(true, "dev origin " + origin);
  }
  // …and an origin that was not configured stays rejected even in that project.
  assert.equal(
    header(
      withDev(new Request("https://edge.test", { headers: { origin: "https://other.example" } })),
      "access-control-allow-origin",
    ),
    undefined,
  );
  ok(true, "unconfigured origin still rejected with CORS_DEV_ORIGINS set");

  // The policy must be an explicit allowlist, not a reflection of the request.
  const otpSource = read("supabase/functions/_shared/otp.ts");
  assert.doesNotMatch(otpSource, /headers\.get\("origin"\)\s*\?\?\s*"\*"/);
  assert.match(otpSource, /PRODUCTION_ORIGINS/);
  assert.match(otpSource, /isAllowedOrigin/);
  ok(true, "otp.ts is an allowlist");

  // ---------- 2. AI_RATE_SALT has no fallback ----------

  const ai = read("supabase/functions/rucuso-ai/index.ts");
  // The only permitted default is the empty string, which the handler rejects.
  assert.doesNotMatch(ai, /AI_RATE_SALT"\s*\|\|\s*["'][^"']/, "no non-empty literal default for AI_RATE_SALT");
  assert.match(ai, /Deno\.env\.get\("AI_RATE_SALT"\)\s*\|\|\s*""/, "an unset salt reads as empty, not as a constant");
  assert.match(ai, /function rateSalt\(\)/);
  assert.match(ai, /if \(!rateSalt\(\)\)/, "the salt is checked before any key is built");
  // The check has to come before the bucket key is derived, otherwise the
  // fail-closed branch is unreachable in the only place it matters.
  assert.ok(
    ai.indexOf("if (!rateSalt())") < ai.indexOf('await hashKey(callerFingerprint(req))'),
    "the salt check precedes hashKey()",
  );
  // And the check precedes the shared ai_queries lookup, so no row is ever
  // written under a key derived from a missing salt.
  assert.ok(
    ai.indexOf("if (!rateSalt())") < ai.indexOf('from("ai_queries")'),
    "the salt check precedes the rate-limit ledger",
  );
  ok(true, "rucuso-ai fails closed without AI_RATE_SALT");

  const readme = read("README.md");
  assert.match(readme, /supabase secrets set AI_RATE_SALT="\$\(openssl rand -base64 32\)"/);
  assert.match(readme, /`AI_RATE_SALT` is \*\*required for `rucuso-ai`\*\*/);
  // The old form was a shell redirect that fails when pasted.
  assert.doesNotMatch(readme, /AI_RATE_SALT=<openssl/);
  ok(true, "README documents the required salt and a runnable command");

  // ---------- 3. migration 038 ----------

  const files = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql"));
  const mig = files.find((f) => f.startsWith("038_"));
  assert.ok(mig, "a migration 038 exists");
  // Applied migrations are never rewritten: 038 must be a new file, and the
  // sequence must still be unique and ascending (sql-structure.test.js checks
  // ordering; this checks the new one did not collide with an existing number).
  const numbers = files.map((f) => Number(f.slice(0, 3)));
  assert.equal(new Set(numbers).size, numbers.length, "migration numbers stay unique");
  assert.ok(numbers.includes(38) && Math.max(...numbers) >= 38, "038 remains present as later migrations are added");

  const sql = read("supabase/migrations/" + mig);
  assert.match(sql, /create or replace function public\.log_data_access\(/);
  assert.match(sql, /security invoker/, "SECURITY INVOKER: the audit_logs insert policy still applies");
  assert.match(sql, /set search_path = public, pg_temp/);
  assert.doesNotMatch(sql, /sees_all_ministries\s*\(/, "038 does not call ministry visibility");
  // It is named once, in the header, to say it is deliberately untouched —
  // so assert on the statements that would actually change it.
  for (const forbidden of [
    /create\s+(or\s+replace\s+)?function\s+public\.sees_all_ministries/,
    /alter\s+function\s+public\.sees_all_ministries/,
    /drop\s+function\s+public\.sees_all_ministries/,
    /create\s+policy[^\n]*sees_all_ministries/,
  ]) assert.doesNotMatch(sql, forbidden, "038 does not change ministry visibility");
  assert.doesNotMatch(sql, /\bdelete\s+from\b|\btruncate\b|\bdrop\s+(table|policy)\b/i, "038 deletes nothing");

  // The audit row carries actor, operation, outcome and a count — nothing else.
  const insert = sql.match(/insert into public\.audit_logs[\s\S]*?;/);
  assert.ok(insert, "038 writes an audit_logs row");
  assert.match(insert[0], /actor_id/);
  assert.match(insert[0], /action/);
  assert.match(insert[0], /record_count/);
  for (const column of ["full_name", "phone", "registration_number", "bank_account", "email", "payload", "row_data"]) {
    assert.ok(!insert[0].includes(column), "038 must not write " + column);
  }
  // Both writes (the allowed one and the refused one) are count-only.
  assert.equal((sql.match(/insert into public\.audit_logs/g) || []).length, 2, "two insert sites, both audited");
  assert.ok(!/\bp_payload\b|\bp_rows\b|\bp_data\b/.test(sql), "no row payload parameter exists");
  ok(true, "migration 038 records only actor/operation/outcome/count");

  assert.match(
    sql,
    /'requested', 'prepared', 'download_initiated', 'attempted', 'committed', 'failed'/,
    "the outcome vocabulary: no 'downloaded', and attempted separate from committed",
  );
  // Stage and operation must agree, otherwise a caller could record a stage
  // that never happened.
  assert.match(sql, /INVALID_STAGE/, "a stage that cannot belong to the operation is refused");
  assert.match(sql, /'\.denied'/, "a refusal is recorded by the server, not by the caller");
  assert.match(
    sql,
    /revoke all on function public\.log_data_access\(text, text, text, integer\) from public, anon, authenticated/,
    "anon must not be able to write audit rows",
  );
  ok(true, "038 outcome vocabulary and grants");

  // ---------- the refusal contract ----------
  // A refusal returns -1 instead of raising: an exception aborts the
  // transaction and rolls back the '.denied' row written a moment earlier,
  // so the refused attempt would leave no trace at all. Verified against an
  // isolated PostgreSQL (tests/audit-log-postgres.integration.js), which is
  // where the rollback was actually observed.
  assert.match(sql, /return -1;/, "038 returns -1 for a refusal");
  assert.doesNotMatch(
    sql,
    /raise\s+exception\s+'NOT_AUTHORIZED'/i,
    "038 must not raise NOT_AUTHORIZED — that would roll back the .denied row",
  );
  // The '.denied' insert is attempted only when the caller could clear the
  // "staff write audit" policy anyway, so a student, an inactive account or
  // one mid-password-change gets -1 with no row rather than a policy error.
  assert.match(
    sql,
    /if v_actor is not null and public\.is_staff\(\) then\s*\n\s*insert into public\.audit_logs/,
    "the .denied row is only written where is_staff() would let it be",
  );
  // Validation runs before the authorisation branch, so malformed input is
  // refused the same way for every caller, including an anonymous one.
  const firstCheck = sql.search(/INVALID_OPERATION/);
  const authBranch = sql.search(/v_authorized := case p_dataset/);
  assert.ok(firstCheck > -1 && authBranch > -1 && firstCheck < authBranch,
    "input validation precedes the authorisation check");
  assert.match(sql, /INVALID_STAGE/, "stage and operation must agree");
  ok(true, "038 refuses with -1, records .denied only for staff, validates first");

  // Every dataset the map names has a real server-side gate behind it, so the
  // map cannot quietly become wider than the permissions it re-states.
  for (const helper of [
    "public.is_super_admin()",
    "public.has_permission('manage_students')",
    "public.is_executive_leader()",
    "public.is_heslb_manager()",
    "public.can_manage_sports()",
    "public.can_manage_loan_pending()",
    "public.can_manage_loan_challenges()",
    "public.can_manage_tuition_signing()",
  ]) {
    assert.ok(sql.includes(helper), "038 checks " + helper);
  }
  // The students branch must be the same condition as the RLS policy in 015,
  // not a subset of it: an executive leader who may already read every student
  // row must not be refused by the audit function and stamped '.denied'.
  const policy015 = read("supabase/migrations/015_executive_rbac_and_announcement_validation.sql");
  const policyCondition = policy015.match(/create policy "authorized read students"[\s\S]*?;/)[0];
  for (const clause of ["is_super_admin()", "has_permission('manage_students')", "is_executive_leader()"]) {
    assert.ok(policyCondition.includes(clause), "015 policy contains " + clause);
  }
  const studentsBranch = sql.match(/when 'students'[\s\S]*?when 'heslb_beneficiaries'/)[0];
  for (const clause of ["is_super_admin()", "has_permission('manage_students')", "is_executive_leader()"]) {
    assert.ok(studentsBranch.includes(clause), "038 students branch contains " + clause);
  }
  ok(true, "the dataset map matches existing gates, including the full students policy");

  // ---------- 4. the browser actually calls it ----------

  const studentsPage = read("admin/students/index.html");
  const calls = [...studentsPage.matchAll(/logDataAccess\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"/g)]
    .map((m) => m[1] + ":" + m[2] + ":" + m[3]);
  for (const expected of [
    "export:students:requested",
    "export:students:prepared",
    "export:students:download_initiated",
    "export:students:failed",
    "import:students:requested",
    "import:students:attempted",
    "import:students:committed",
    "import:students:failed",
  ]) {
    assert.ok(calls.includes(expected), "students page logs " + expected);
  }
  // Nothing may claim the file reached disk, and imports must report the two
  // counts separately.
  for (const forbidden of ["export:students:downloaded", "export:students:saved",
    "export:students:completed", "import:students:completed", "import:students:prepared"]) {
    assert.ok(!calls.includes(forbidden), "students page must not log " + forbidden);
  }
  ok(true, "student export and import are audited with accurate stages");

  const heslbPage = read("admin/heslb/index.html");
  for (const expected of ["export:heslb_beneficiaries:requested", "export:heslb_beneficiaries:prepared",
    "export:heslb_beneficiaries:download_initiated", "export:heslb_beneficiaries:failed",
    "import:heslb_beneficiaries:requested", "import:heslb_beneficiaries:attempted",
    "import:heslb_beneficiaries:committed", "import:heslb_beneficiaries:failed"]) {
    assert.ok(heslbPage.includes(`logDataAccess("${expected.split(":")[0]}", "${expected.split(":")[1]}", "${expected.split(":")[2]}"`),
      "heslb page logs " + expected);
  }
  assert.ok(!heslbPage.includes('logDataAccess("import", "heslb_beneficiaries", "completed"'),
    "heslb import must not log the ambiguous 'completed'");
  ok(true, "HESLB export and import are audited with accurate stages");

  // Every bulk exporter that ships a file logs the attempt.
  const exporters = {
    "js/sports-admin.js": "sports_roster",
    "js/loan-pending-admin.js": "loan_pending",
    "js/tuition-signing-admin.js": "tuition_signing",
    "js/loan-challenges-admin.js": "loan_challenges",
  };
  for (const [file, dataset] of Object.entries(exporters)) {
    const src = read(file);
    assert.ok(src.includes(`'${dataset}'`), file + " names its dataset");
    assert.ok(/auditAccess\('export','[^']+','requested'\)/.test(src), file + " logs requested");
    assert.ok(/auditAccess\('export','[^']+','prepared',/.test(src), file + " logs prepared");
    assert.ok(/auditAccess\('export','[^']+','download_initiated',/.test(src),
      file + " logs download_initiated — started, not saved");
    assert.ok(/auditAccess\('export','[^']+','failed'\)/.test(src), file + " logs failed");
    assert.ok(!/auditAccess\('export','[^']+','downloaded'\)/.test(src),
      file + " must never claim the file reached disk");
  }
  // No exporter anywhere may use an outcome the server would refuse, or one
  // that overstates what happened.
  for (const file of ["admin/students/index.html", "admin/heslb/index.html", ...Object.keys(exporters)]) {
    const src = read(file);
    assert.ok(!/'(downloaded|saved|completed)'/.test(src.replace(/\/\/.*$/gm, "")),
      file + " uses only the agreed outcome vocabulary");
  }
  assert.match(read("js/community-common.js"), /window\.RucusoCommunity=\{[^}]*auditAccess/);
  // Once a dataset has been refused, the caller records no further outcome for
  // it: a module's catch-block 'failed' call must not add a second row after
  // the server has already written '.denied'.
  const common = read("js/community-common.js");
  assert.match(common, /const auditRefused = new Set\(\)/, "refusals are remembered");
  assert.match(common, /if \(auditRefused\.has\(key\)\) return false;/, "a remembered refusal short-circuits");
  assert.match(common, /auditRefused\.add\(key\)/, "a refusal is remembered when it happens");
  ok(true, "all four community exporters are audited and share the helper");

  // The audit line must never carry a record: only a count.
  const auditCallSites = [
    ...studentsPage.matchAll(/logDataAccess\([^)]*\)/g),
    ...heslbPage.matchAll(/logDataAccess\([^)]*\)/g),
    ...Object.keys(exporters).flatMap((f) => [...read(f).matchAll(/auditAccess\([^)]*\)/g)]),
  ];
  for (const [call] of auditCallSites) {
    assert.ok(
      !/full_name|first_name|last_name|phone|registration_number|account|bank|email|payload/i.test(call),
      "audit call must not pass a record: " + call,
    );
  }
  ok(true, "no audit call carries a name, phone number, account or row");

  // logDataAccess() is a gate for a refusal and a warning for everything
  // else, so an un-applied migration cannot break a download that RLS allows.
  // A refusal now arrives two ways: as RPC error 42501 (older migration) or
  // as the return value -1 (038). Both must stop the caller.
  const client = read("supabase/supabase-client.js");
  const helper = client.match(/async logDataAccess\([\s\S]*?\n    \},/);
  assert.ok(helper, "RucusoAPI.logDataAccess exists");
  assert.match(helper[0], /error\.code === "42501"/, "NOT_AUTHORIZED is thrown on 42501");
  assert.match(
    helper[0],
    /data === -1 \|\| \(typeof data === "number" && data < 0\)/,
    "the -1 return value from 038 is treated as a refusal too",
  );
  assert.match(helper[0], /console\.warn\("data-access audit write failed:"/, "other errors only warn");
  assert.match(helper[0], /p_record_count/);
  ok(true, "logDataAccess throws on 42501 and on -1, and only warns otherwise");

  console.log(
    "Edge CORS/audit: allowlisted origins echo and everything else gets no " +
    "Access-Control-Allow-Origin; AI_RATE_SALT fails closed with no literal " +
    "default; migration 038 writes actor/operation/outcome/count only and " +
    "every bulk export and import path calls it.",
  );
  console.log("  (" + checks + " checks)");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

