// Migration 038 executed against an isolated PostgreSQL engine (PGlite).
// Synthetic users and rows only. No network, no production, no writes outside
// an in-memory database that is discarded when the process exits.
//
//   RUCUSO_PGLITE_PATH=/path/to/node_modules/@electric-sql/pglite \
//     node tests/audit-log-postgres.integration.js
//
// The other audit tests read the source. This one runs it, because the claims
// that matter here are runtime claims:
//
//   1. log_data_access() is SECURITY INVOKER with a pinned search_path, and
//      only `authenticated` can execute it.
//   2. It writes actor, stage and count — never a name, phone number or row —
//      and actor_id is always the caller, so it cannot be used to attribute an
//      action to somebody else.
//   3. Anonymous, student, inactive and must_change_password callers are
//      refused; a staff account that lacks the dataset permission is refused
//      AND recorded by the server as '.denied'.
//   4. Audit rows are append-only: no role, including super_admin, can update
//      or delete one, and a student cannot insert one.
//   5. Authorisation for the data itself (students RLS) holds whether or not
//      the browser ever calls the logging function — proven by revoking
//      EXECUTE on it and re-running the reads.
//   6. A logging failure is not swallowed: if the audit insert is refused the
//      call raises instead of reporting success.
//
// Helper functions and policies are extracted verbatim from the migrations
// that define them (004, 015, 032, schema.sql, 038) so the test exercises the
// production statements rather than a paraphrase of them.

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let checks = 0;
function ok(value, message) {
  checks++;
  assert.ok(value, message);
}

// ---------- extracting real SQL ----------

function statement(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("marker not found: " + marker);
  const end = src.indexOf(";", start);
  if (end < 0) throw new Error("statement end not found after: " + marker);
  return src.slice(start, end + 1);
}

function functionOf(src, qualified) {
  const start = src.indexOf("create or replace function " + qualified);
  if (start < 0) throw new Error("function not found: " + qualified);
  const end = src.indexOf("$$;", start);
  if (end < 0) throw new Error("body end not found: " + qualified);
  return src.slice(start, end + 3);
}

const M004 = read("supabase/migrations/004_roles_permissions.sql");
const M015 = read("supabase/migrations/015_executive_rbac_and_announcement_validation.sql");
const M032 = read("supabase/migrations/032_security_permissions.sql");
const M038 = read("supabase/migrations/038_data_access_audit.sql");
const SCHEMA = read("supabase/schema.sql");

// ---------- the harness ----------

async function build(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

    create table public.profiles (
      id uuid primary key,
      active boolean not null default true,
      role text,
      position text,
      ministry_id uuid,
      permissions jsonb not null default '{}'::jsonb,
      must_change_password boolean not null default false
    );
    create table public.leadership_positions (
      key text primary key,
      active boolean not null default true,
      sees_all_ministries boolean not null default false
    );
    create table public.ministries (
      id uuid primary key,
      name text,
      active boolean not null default true
    );
    create table public.students (
      id uuid primary key default gen_random_uuid(),
      full_name text,
      phone_number text,
      registration_number text
    );
  `);

  // audit_logs exactly as schema.sql defines it, plus the policies in the
  // order they are applied in production (schema.sql, then 004 replacing the
  // read policy). Policies are created after the helper functions below
  // because they reference them at creation time.
  await db.exec(statement(SCHEMA, "create table if not exists audit_logs"));
  await db.exec(`
    alter table public.students enable row level security;
    alter table public.audit_logs enable row level security;
    grant usage on schema public to anon, authenticated;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to anon, authenticated;
  `);

  // Helper functions, verbatim from 032 (the migration that gave all of them
  // a pinned search_path).
  for (const name of ["is_staff", "is_super_admin", "has_permission", "is_executive_leader", "is_heslb_manager"]) {
    await db.exec(functionOf(M032, "public." + name));
  }

  // log_data_access()'s dataset map names six helpers. Two of them
  // (students, heslb_beneficiaries) are tested below with their real bodies;
  // the other four are pulled in by the CASE expression at plan time, so they
  // have to exist here even though no assertion in this file calls them. They
  // are signature stand-ins that return false, matching the "no permission"
  // default — not copies of the real ministry-scoped logic, which needs
  // sports_settings / loan tables that belong to other migrations.
  for (const name of ["can_manage_sports", "can_manage_loan_pending", "can_manage_loan_challenges", "can_manage_tuition_signing"]) {
    await db.exec(
      `create or replace function public.${name}() returns boolean
       language sql stable security definer set search_path = '' as
       $$ select false $$;`);
  }

  // The function under test, verbatim from 038, including its grants.
  await db.exec(functionOf(M038, "public.log_data_access"));
  await db.exec(statement(M038, "revoke all on function public.log_data_access"));
  await db.exec(statement(M038, "grant execute on function public.log_data_access"));

  await db.exec(statement(SCHEMA, 'create policy "staff write audit"'));
  await db.exec(statement(M004, 'create policy "super_admin read audit"'));
  await db.exec(statement(M004, 'create policy "authorized write students"'));
  await db.exec(statement(M015, 'create policy "authorized read students"'));
}

// ---------- acting as a caller ----------

async function asRole(db, role, sub) {
  await db.query("set role " + role);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [sub || ""]);
}

async function asRoot(db) {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
}

async function call(db, operation, dataset, outcome, count) {
  try {
    const r = await db.query("select public.log_data_access($1, $2, $3, $4)", [
      operation, dataset, outcome, count === undefined ? null : count,
    ]);
    return { ok: true, value: r.rows[0].log_data_access };
  } catch (error) {
    return { ok: false, error };
  }
}

const message = (r) => String(r.error && (r.error.message || r.error));

async function count(db, sql) {
  const r = await db.query(sql);
  return Number(r.rows[0].n);
}

// ---------- run ----------

(async () => {
  const { PGlite } = require(process.env.RUCUSO_PGLITE_PATH || "@electric-sql/pglite");
  const db = new PGlite();

  try {
    await build(db);

    // ---- 1. shape and grants ----
    const shape = await db.query(`
      select p.prosecdef, p.proconfig, pg_get_function_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'log_data_access'`);
    assert.equal(shape.rows.length, 1, "log_data_access exists");
    assert.equal(shape.rows[0].prosecdef, false, "SECURITY INVOKER, not DEFINER");
    assert.ok(
      (shape.rows[0].proconfig || []).some((c) => c.includes("search_path=public, pg_temp")),
      "search_path pinned: " + JSON.stringify(shape.rows[0].proconfig),
    );
    assert.match(shape.rows[0].args, /^p_operation text, p_dataset text, p_outcome text/,
      "no actor parameter — the caller cannot attribute the row to anybody else");
    ok(true, "shape: invoker, pinned search_path, four parameters");

    assert.equal(
      await db.query("select has_function_privilege('anon', 'public.log_data_access(text,text,text,integer)', 'execute') as p")
        .then((r) => r.rows[0].p),
      false, "anon cannot execute",
    );
    assert.equal(
      await db.query("select has_function_privilege('authenticated', 'public.log_data_access(text,text,text,integer)', 'execute') as p")
        .then((r) => r.rows[0].p),
      true, "authenticated can execute",
    );
    ok(true, "grants: authenticated only");

    // ---- 2. seed synthetic users and data ----
    const M_LOANS = "11111111-1111-1111-1111-111111111111";
    const U = {
      super: "aaaaaaaa-0000-0000-0000-000000000001",
      adminNoPerm: "aaaaaaaa-0000-0000-0000-000000000002",
      adminPerm: "aaaaaaaa-0000-0000-0000-000000000003",
      student: "aaaaaaaa-0000-0000-0000-000000000004",
      inactive: "aaaaaaaa-0000-0000-0000-000000000005",
      mustChange: "aaaaaaaa-0000-0000-0000-000000000006",
      leader: "aaaaaaaa-0000-0000-0000-000000000007",
      heslbAdmin: "aaaaaaaa-0000-0000-0000-000000000008",
    };
    await db.exec(`
      insert into public.ministries (id, name, active) values
        ('${M_LOANS}', 'Ministry of Loans and Empowerment', true);
      insert into public.leadership_positions (key, active, sees_all_ministries) values
        ('president', true, true), ('minister', true, false);
      insert into public.profiles (id, active, role, position, ministry_id, permissions, must_change_password) values
        ('${U.super}',        true,  'super_admin', null, null, '{}'::jsonb, false),
        ('${U.adminNoPerm}',  true,  'admin',       null, null, '{}'::jsonb, false),
        ('${U.adminPerm}',    true,  'admin',       null, null, '{"manage_students":"true"}'::jsonb, false),
        ('${U.student}',      true,  'student',     null, null, '{}'::jsonb, false),
        ('${U.inactive}',     false, 'admin',       null, null, '{"manage_students":"true"}'::jsonb, false),
        ('${U.mustChange}',   true,  'admin',       null, null, '{"manage_students":"true"}'::jsonb, true),
        ('${U.leader}',       true,  'leader',      'president', null, '{}'::jsonb, false),
        ('${U.heslbAdmin}',   true,  'admin',       null, '${M_LOANS}', '{"manage_heslb_beneficiaries":"true"}'::jsonb, false);
      insert into public.students (id, full_name, phone_number, registration_number) values
        ('bbbbbbbb-0000-0000-0000-000000000001', 'Nani Mfano', '0712345678', 'RUC/2026/0001');
    `);
    ok(true, "synthetic users seeded");

    // ---- 3. nobody anonymous ----
    await asRole(db, "authenticated", null);
    const anonCall = await call(db, "export", "students", "requested");
    assert.equal(anonCall.ok && anonCall.value, -1, "anonymous caller refused with -1");
    await asRoot(db);
    assert.equal(await count(db, "select count(*)::int n from public.audit_logs"), 0,
      "anonymous caller wrote nothing");
    ok(true, "anonymous: -1 and no row");

    // ---- 4. student: refused, cannot write audit, cannot read students ----
    await asRole(db, "authenticated", U.student);
    const studentCall = await call(db, "export", "students", "requested");
    assert.equal(studentCall.ok && studentCall.value, -1, "student refused with -1");
    assert.equal(
      await count(db, "select count(*)::int n from public.students"), 0,
      "student reads 0 student rows through RLS");
    const studentInsert = await db.query(
      "insert into public.audit_logs (actor_id, action) values ($1, 'forged')", [U.student])
      .then(() => null, (e) => e);
    assert.ok(studentInsert, "student cannot insert an audit row directly");
    // audit_logs is read as the superuser here: the caller is deliberately not
    // allowed to read it back (see the 'super_admin read audit' policy).
    await asRoot(db);
    assert.equal(await count(db, `select count(*)::int n from public.audit_logs where actor_id = '${U.student}'`), 0,
      "student cannot use the function to write an audit row");
    ok(true, "student: refused, writes nothing, reads nothing");

    // ---- 5. inactive and must_change_password ----
    await asRole(db, "authenticated", U.inactive);
    const inactiveCall = await call(db, "export", "students", "requested");
    assert.equal(inactiveCall.ok && inactiveCall.value, -1, "inactive account refused with -1");
    await asRoot(db);
    assert.equal(await count(db, `select count(*)::int n from public.audit_logs where actor_id = '${U.inactive}'`), 0,
      "inactive account wrote nothing");

    await asRole(db, "authenticated", U.mustChange);
    const mustCall = await call(db, "export", "students", "requested");
    assert.equal(mustCall.ok && mustCall.value, -1, "must_change_password account refused with -1");
    await asRoot(db);
    assert.equal(await count(db, `select count(*)::int n from public.audit_logs where actor_id = '${U.mustChange}'`), 0,
      "must_change_password account wrote nothing");
    ok(true, "inactive and must_change_password: refused, nothing written");

    // ---- 6. staff without the permission: refused AND recorded by the server ----
    await asRole(db, "authenticated", U.adminNoPerm);
    const denied = await call(db, "export", "students", "requested", 7);
    assert.equal(denied.ok && denied.value, -1, "admin without manage_students refused with -1");
    assert.equal(
      await count(db, "select count(*)::int n from public.audit_logs"), 0,
      "and the refused admin cannot read the log back either");
    await asRoot(db);
    const deniedRow = await db.query(
      `select action, details, actor_id, actor_label from public.audit_logs
        where actor_id = '${U.adminNoPerm}'`);
    assert.equal(deniedRow.rows.length, 1,
      "the refusal was recorded by the server, and it survived: -1 instead of an exception, " +
      "because an exception would have rolled this row back");
    assert.equal(deniedRow.rows[0].action, "data_export.students.denied",
      "the '.denied' suffix is derived by the server, not sent by the caller");
    assert.equal(deniedRow.rows[0].details, "record_count=7");
    assert.equal(deniedRow.rows[0].actor_label, null, "no label, no PII");
    ok(true, "staff without permission: -1 plus a durable server-written .denied row");

    // ---- 7. authorised callers ----
    await asRole(db, "authenticated", U.super);
    const superExport = await call(db, "export", "students", "requested");
    assert.equal(superExport.ok && superExport.value, 1, "super_admin export allowed");
    const superImport = await call(db, "import", "students", "attempted", 500);
    assert.equal(superImport.ok && superImport.value, 1, "super_admin import allowed");
    const superCommit = await call(db, "import", "students", "committed", 497);
    assert.equal(superCommit.ok && superCommit.value, 1, "import committed stage allowed");
    ok(true, "super_admin: export and import stages accepted");

    await asRole(db, "authenticated", U.adminPerm);
    const permCall = await call(db, "export", "students", "download_initiated", 501);
    assert.equal(permCall.ok && permCall.value, 1, "admin with manage_students allowed");

    await asRole(db, "authenticated", U.leader);
    const leaderCall = await call(db, "export", "students", "prepared", 12);
    assert.equal(leaderCall.ok && leaderCall.value, 1, "executive leader allowed (same as the RLS policy)");

    await asRole(db, "authenticated", U.heslbAdmin);
    const heslbOk = await call(db, "export", "heslb_beneficiaries", "requested");
    assert.equal(heslbOk.ok && heslbOk.value, 1, "HESLB manager allowed for the heslb dataset");
    const heslbWrong = await call(db, "export", "heslb_beneficiaries", "prepared", 3);
    // same account, different dataset: allowed only where its gate allows it
    assert.equal(heslbWrong.ok, true, "prepared stage for the same dataset allowed");

    await asRole(db, "authenticated", U.adminNoPerm);
    const wrongDataset = await call(db, "export", "heslb_beneficiaries", "requested");
    assert.equal(wrongDataset.ok && wrongDataset.value, -1,
      "admin without the HESLB permission refused on that dataset");
    const unknownDataset = await call(db, "export", "feedback", "requested");
    assert.equal(unknownDataset.ok && unknownDataset.value, -1,
      "a dataset that is not on the map is refused by default");
    ok(true, "permission holders allowed; the gate is per dataset, unknown refused");

    // ---- 8. attribution: actor_id is always the caller ----
    await asRoot(db);
    const actors = await db.query(
      `select actor_id, action from public.audit_logs order by created_at, id`);
    const rows = actors.rows;
    assert.ok(rows.length >= 5, "several rows written");
    assert.ok(rows.every((r) => r.actor_id !== null), "actor_id always set");
    assert.ok(
      rows.some((r) => String(r.actor_id) === U.super && r.action === "data_export.students.requested"),
      "the super_admin row is attributed to super_admin");
    assert.ok(
      rows.some((r) => String(r.actor_id) === U.adminNoPerm && r.action.endsWith(".denied")),
      "the denied row is attributed to the caller who was refused");
    ok(true, "attribution: every row names the caller, nobody else");

    // ---- 9. append-only: nobody can edit or erase an audit row ----
    await asRoot(db);
    const before = await count(db, "select count(*)::int n from public.audit_logs");
    for (const [role, sub] of [["authenticated", U.super], ["authenticated", U.adminNoPerm], ["authenticated", U.student]]) {
      await asRole(db, role, sub);
      // UPDATE and DELETE do not raise when no policy allows them — they match
      // no row. So the test is not "it errored" but "it changed nothing", which
      // is checked from the superuser below.
      await db.query("update public.audit_logs set action = 'forged'").catch(() => {});
      await db.query("delete from public.audit_logs").catch(() => {});
    }
    await asRoot(db);
    assert.equal(await count(db, "select count(*)::int n from public.audit_logs"), before,
      "the log is unchanged after every edit attempt");
    assert.equal(
      await count(db, "select count(*)::int n from public.audit_logs where action = 'forged'"),
      0, "no row was renamed to 'forged' by any role");

    // Not a failure but a property worth pinning down: a staff member CAN
    // insert an audit row directly, because RucusoAPI.logAction() does exactly
    // that and the whole app's ordinary audit trail depends on the
    // "staff write audit" policy. Staff are the trusted population here, and
    // log_data_access() cannot be used to name a different actor — that is
    // what the assertions above and in section 8 establish. Students cannot
    // insert at all, and nobody at all can rewrite what is already recorded.
    await asRole(db, "authenticated", U.student);
    const studentDirectInsert = await db.query(
      "insert into public.audit_logs (actor_id, action) values ($1, 'forged')", [U.student])
      .then(() => null, (e) => e);
    assert.ok(studentDirectInsert, "a student cannot insert an audit row directly");
    await asRole(db, "authenticated", U.super);
    const staffInsert = await db.query(
      "insert into public.audit_logs (actor_id, action) values ($1, 'logAction-shaped')", [U.super])
      .then(() => null, (e) => e);
    assert.equal(staffInsert, null,
      "a staff insert still works, because logAction() depends on it");
    await asRoot(db);
    await db.query("delete from public.audit_logs where action = 'logAction-shaped'");
    ok(true, "append-only: no updates, no deletes, no student inserts");

    // ---- 10. validation and stage vocabulary ----
    await asRole(db, "authenticated", U.super);
    const cases = [
      [["read", "students", "requested"], /INVALID_OPERATION/],
      [["export", "Students", "requested"], /INVALID_DATASET/],
      [["export", "students;drop", "requested"], /INVALID_DATASET/],
      [["export", "students", "downloaded"], /INVALID_OUTCOME/],
      [["export", "students", "completed"], /INVALID_OUTCOME/],
      [["export", "students", "committed", 1], /INVALID_STAGE/],
      [["import", "students", "prepared", 1], /INVALID_STAGE/],
      [["import", "students", "download_initiated", 1], /INVALID_STAGE/],
      [["export", "students", "requested", -1], /INVALID_COUNT/],
      [["export", "students", "failed", 100000001], /INVALID_COUNT/],
    ];
    for (const [args, expected] of cases) {
      const r = await call(db, ...args);
      assert.ok(!r.ok, args.join("/") + " must be refused");
      assert.match(message(r), expected, args.join("/") + " -> " + message(r));
    }
    ok(true, "validation: operation, dataset, outcome, stage and count");

    // ---- 11. a logging failure is not swallowed ----
    await asRoot(db);
    const requestedBefore = await count(
      db, "select count(*)::int n from public.audit_logs where action = 'data_export.students.requested'");
    await db.exec('drop policy "staff write audit" on public.audit_logs');
    await asRole(db, "authenticated", U.super);
    const broken = await call(db, "export", "students", "requested");
    assert.ok(!broken.ok, "call raises when the audit insert is refused (fail closed)");
    assert.match(message(broken), /row-level security|permission denied|42501/, message(broken));
    await asRoot(db);
    assert.equal(
      await count(db, "select count(*)::int n from public.audit_logs where action = 'data_export.students.requested'"),
      requestedBefore, "no success row appeared while logging was impossible");
    await db.exec('create policy "staff write audit" on public.audit_logs for insert with check (is_staff())');
    ok(true, "logging failure: raised explicitly, never reported as success");

    // ---- 12. no PII in the log ----
    const auditDump = await db.query(
      `select coalesce(actor_label, '') || '|' || coalesce(details, '') || '|' || action as line
         from public.audit_logs`);
    const blob = auditDump.rows.map((r) => r.line).join("\n");
    assert.ok(!blob.includes("0712345678"), "no phone number in the log");
    assert.ok(!blob.includes("Nani Mfano"), "no name in the log");
    assert.ok(!blob.includes("RUC/2026/0001"), "no registration number in the log");
    assert.ok(!/actor_label/.test(blob) || blob.split("\n").every((l) => l.split("|")[0] === ""),
      "actor_label is always empty");
    ok(true, "the log carries no PII");

    // ---- 13. authorisation for the data does not depend on the browser ----
    await asRoot(db);
    await db.exec("revoke execute on function public.log_data_access(text, text, text, integer) from authenticated");
    await asRole(db, "authenticated", U.student);
    const noCall = await call(db, "export", "students", "requested");
    assert.ok(!noCall.ok, "with EXECUTE revoked the logging call fails");
    assert.match(message(noCall), /permission denied/, message(noCall));
    assert.equal(await count(db, "select count(*)::int n from public.students"), 0,
      "student still reads nothing with the logging function unavailable");
    await asRole(db, "authenticated", U.super);
    assert.equal(await count(db, "select count(*)::int n from public.students"), 1,
      "super_admin still reads the row with the logging function unavailable");
    assert.equal(
      await db.query("select relrowsecurity from pg_class where relname = 'students'")
        .then((r) => r.rows[0].relrowsecurity),
      true, "students RLS is on");
    await asRoot(db);
    await db.exec("grant execute on function public.log_data_access(text, text, text, integer) to authenticated");
    ok(true, "RLS holds whether or not the logging function is ever called");

    console.log("audit-log-postgres: " + checks + " checks passed");
  } finally {
    await db.close();
  }
})().catch((error) => {
  console.error("audit-log-postgres FAILED");
  console.error(error);
  process.exit(1);
});
