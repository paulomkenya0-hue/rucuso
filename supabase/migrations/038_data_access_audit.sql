-- 038: server-side audit for bulk export/import + the last three unpinned
-- SECURITY DEFINER functions.
--
-- WHY THIS EXISTS
-- The student registry is readable only through RLS policies (004/015), so the
-- data itself was never "protected only by JavaScript". What was missing was an
-- explicit, server-checked record that somebody *attempted* a bulk export or
-- import: admin/students/index.html downloaded the whole table and wrote no
-- audit row at all, and the only authorisation the browser performed was a
-- client-side hasPermission() call.
--
-- log_data_access() closes that. It is deliberately small:
--   * SECURITY INVOKER — the INSERT still has to satisfy the "staff write audit"
--     policy on audit_logs, so this function cannot be used to write rows that
--     the caller could not already insert directly. It adds validation and a
--     per-dataset authorisation check on top, it does not replace RLS.
--   * No data leaves it. actor_id is auth.uid(); actor_label is left NULL on
--     purpose. The only payload is record_count. No name, phone number, bank
--     account, registration number or exported row is ever written here.
--   * The outcome vocabulary separates the stages of an operation without ever
--     claiming more than the server can know:
--       requested         the operation was asked for (export and import)
--       prepared          export only: the rows were assembled in memory
--       download_initiated export only: the browser created the file and
--                         invoked its download. This is deliberately NOT
--                         'downloaded' or 'saved': the server cannot observe a
--                         browser writing a file to disk, so it must not claim
--                         that it happened, only that it was started.
--       attempted         import only: this many rows were parsed and submitted
--       committed         import only: this many rows actually landed
--       failed            it broke
--     attempted and committed are separate numbers on purpose: an import that
--     parses 500 rows and writes 497 must not read as if 500 were stored.
--
--   * Return contract — this is the part that looks wrong until you know why:
--       >= 0   the stage was authorised and one audit row was written
--       -1     the caller is NOT authorised for this dataset. A '.denied' row
--              has been written by the server first, where the caller is staff
--              enough to write one.
--     A refusal returns -1 instead of raising NOT_AUTHORIZED on purpose. An
--     exception aborts the transaction, which rolls back the '.denied' row
--     written a moment earlier — the refusal would never reach the log, and
--     recording refused attempts is the whole reason this function exists.
--     (This was not a theoretical worry: running the function against an
--     isolated PostgreSQL confirmed the row was lost until it returned -1.)
--     Callers must treat -1 as a refusal and stop; RLS on the underlying data
--     is enforced separately, so a caller that ignores -1 still reads nothing.
--
--     The '.denied' row is only written when is_staff() holds — the same test
--     the "staff write audit" policy applies — so a student, an inactive
--     account or an account that must still change its password cannot write
--     one either. Those callers get -1 and no row, which is the honest
--     outcome: there is no row for them to write with.
--
--     Invalid input still raises 22023, for every caller including anonymous,
--     so malformed requests cannot hide behind a permission check. If the audit
--     insert itself fails the error is not swallowed either: it propagates and
--     the call does not report success it did not achieve. No audit, no export.
--
-- WHAT THIS DOES NOT DO
--   * It does not change sees_all_ministries, leadership privileges, ministry
--     scoping or any existing permission. The dataset map below re-states gates
--     that already exist elsewhere; it does not widen them.
--   * It does not alter any previously applied migration.
--   * It creates no purge job. Retention is proposal-only (see
--     DATA_RETENTION_AND_BACKUP_RUNBOOK.md) and closed batch snapshots stay.
begin;

-- ---------------------------------------------------------------------
-- 1. log_data_access()
-- ---------------------------------------------------------------------
create or replace function public.log_data_access(
  p_operation text,
  p_dataset text,
  p_outcome text,
  p_record_count integer default null
) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_authorized boolean := false;
  v_rows integer;
begin
  -- Input is validated first, for every caller including an anonymous one:
  -- a malformed request is refused the same way no matter who sends it, so
  -- invalid input cannot hide behind a permission check.
  if p_operation is null or p_operation not in ('export', 'import') then
    raise exception 'INVALID_OPERATION' using errcode = '22023';
  end if;

  if p_dataset is null or char_length(p_dataset) > 64 or p_dataset !~ '^[a-z_]+$' then
    raise exception 'INVALID_DATASET' using errcode = '22023';
  end if;

  if p_outcome is null or p_outcome not in
     ('requested', 'prepared', 'download_initiated', 'attempted', 'committed', 'failed') then
    raise exception 'INVALID_OUTCOME' using errcode = '22023';
  end if;

  if p_record_count is not null and (p_record_count < 0 or p_record_count > 100000000) then
    raise exception 'INVALID_COUNT' using errcode = '22023';
  end if;

  -- Stage and operation have to agree: an export never 'commits' rows and an
  -- import never 'initiates a download'. Without this a caller could record a
  -- stage that did not happen, which is the same class of lie as claiming a
  -- file was saved.
  if (p_operation = 'export' and p_outcome in ('attempted', 'committed'))
     or (p_operation = 'import' and p_outcome in ('prepared', 'download_initiated')) then
    raise exception 'INVALID_STAGE' using errcode = '22023';
  end if;

  -- Server-side authorisation for the dataset being touched. Every branch is a
  -- helper that already guards the underlying read or write, so this can only
  -- ever match or be narrower than what RLS and the guarded RPCs allow.
  --
  -- The students branch mirrors the "authorized read students" policy in
  -- 015_executive_rbac_and_announcement_validation.sql:38 exactly --
  -- is_super_admin() OR has_permission('manage_students') OR
  -- is_executive_leader(). It names the same three conditions rather than only
  -- the first two, because an executive leader who may already read every
  -- student row must not be refused here and stamped '.denied' for a legitimate
  -- export. Restating the policy does not widen it: the read itself is still
  -- decided by RLS, independently of whether this function is ever called.
  if v_actor is not null then
    v_authorized := case p_dataset
      when 'students'           then (public.is_super_admin()
                                      or public.has_permission('manage_students')
                                      or public.is_executive_leader())
      when 'heslb_beneficiaries' then public.is_heslb_manager()
      when 'sports_roster'      then public.can_manage_sports()
      when 'loan_pending'       then public.can_manage_loan_pending()
      when 'loan_challenges'    then public.can_manage_loan_challenges()
      when 'tuition_signing'    then public.can_manage_tuition_signing()
      else false
    end;
  end if;

  if v_actor is null or v_authorized is distinct from true then
    -- A refusal is still an attempt, and it is recorded here rather than by
    -- the caller precisely because the caller is the one who must not be
    -- trusted to report the outcome. '.denied' is derived by the server and
    -- can never be sent in. The insert still has to clear the "staff write
    -- audit" policy, so it is only attempted when is_staff() says it would
    -- clear it: a student, an inactive account or an account mid-password-
    -- change has no row to write with, and gets -1 without a row rather than
    -- a different error raised by the policy. Either way the caller is refused.
    if v_actor is not null and public.is_staff() then
      insert into public.audit_logs (actor_id, actor_label, action, details)
      values (
        v_actor,
        null,
        'data_' || p_operation || '.' || p_dataset || '.denied',
        case when p_record_count is null then null
             else 'record_count=' || p_record_count::text
        end
      );
    end if;
    -- -1, not an exception: raising here would abort the transaction and roll
    -- back the row inserted just above, so the refused attempt would leave no
    -- trace at all. See the return contract at the top of this file.
    return -1;
  end if;

  insert into public.audit_logs (actor_id, actor_label, action, details)
  values (
    v_actor,
    null,
    'data_' || p_operation || '.' || p_dataset || '.' || p_outcome,
    case when p_record_count is null then null
         else 'record_count=' || p_record_count::text
    end
  );
  get diagnostics v_rows = row_count;

  return v_rows;
end;
$$;

revoke all on function public.log_data_access(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.log_data_access(text, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Pin search_path on the three SECURITY DEFINER functions that still
--    had none in their final state.
--
--    Migration 032 already pinned is_staff/is_super_admin/is_admin/is_leader/
--    has_permission/is_executive_leader, and 026 pinned track_feedback, so the
--    earlier "many unpinned functions" reading was wrong: only these three
--    remained. public, pg_temp keeps every unqualified reference resolving
--    exactly as it does today (public is already on the default path) while
--    removing the "$user" schema, which is the part that lets an attacker who
--    can create an object in a same-named schema shadow a helper.
--
--    No EXECUTE grant is changed here. current_ministry_id() is referenced by
--    the feedback RLS policies in 004, so revoking it from a role that queries
--    those tables would break the policy, not harden it.
-- ---------------------------------------------------------------------
alter function public.lookup_student(text) set search_path = public, pg_temp;
alter function public.current_ministry_id() set search_path = public, pg_temp;
alter function public.current_position() set search_path = public, pg_temp;

-- ---------------------------------------------------------------------
-- 3. Comments so the intent survives the next reader.
-- ---------------------------------------------------------------------
comment on function public.log_data_access(text, text, text, integer) is
  'Records a bulk export/import attempt in audit_logs with actor, operation, stage and record count. Stages: requested | prepared | download_initiated (export) | attempted | committed (import) | failed. No PII, and never a claim that a file reached disk. SECURITY INVOKER: the audit_logs insert policy still applies. Returns the rows written, or -1 when the caller is not authorised for the dataset (a .denied row is written first where the caller is staff); -1 rather than an exception so that refusal is not rolled back. Raises 22023 for invalid input, and propagates an audit insert failure instead of reporting success.';

notify pgrst, 'reload schema';
commit;
