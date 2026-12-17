# Data retention proposal and backup/restore runbook

**Status: proposal only.** Nothing in this file is active. No purge job, no cron, no
`delete from`, no dropped batch exists in the codebase as a result of this document, and
migration `038_data_access_audit.sql` deliberately creates none. Read the approval checklist
at the bottom before anything here is switched on.

Everything below is written for the RUCUSO Supabase project and the static site published
from this repository to GitHub Pages at `https://rucuso.online`.

---

## 1. What is retained today

| Data | Where | Current behaviour |
| --- | --- | --- |
| Student registry (`students`) | Postgres | Kept indefinitely. No job touches it. |
| Feedback (`feedback`, `feedback_status_history`, `internal_notes`, `attachments`) | Postgres + `feedback-attachments` bucket (private) | Kept indefinitely. |
| Leadership, ministries, services, announcements, documents | Postgres + public buckets | Kept indefinitely; rows are edited or deactivated, not deleted. |
| Loan challenges, pending samples, tuition-signing contacts | Postgres | Kept indefinitely. |
| Closed loan batches (`loan_batches`, `loan_batch_rows`) | Postgres | **Immutable snapshots.** Migration `035` keeps closed/sent rows; `033` only allows removing the row of a *currently open* batch. |
| Audit trail (`audit_logs`, `loan_pending_access_log`, `loan_edit_attempts`) | Postgres | `loan_edit_attempts` self-purges at 24 h (`033:21`). The other two are kept. |
| Rate-limit ledgers (`student_lookup_rate_limits`, `heslb_verification_rate_limits`, `otp_verifications`, `ru_usage_*`) | Postgres | Short-lived by design; some rows self-purge at 15 min / 1 day. |
| AI question ledger (`ai_queries`) | Postgres | Kept; question text plus an opaque client key. |
| Backups | Supabase | Project-level, managed by Supabase — see §3. |

So the honest summary is: **the system already retains everything except its own rate-limit
counters, and that is the safe default.** The proposal below adds *deliberate* disposal, not
an accidental one.

---

## 2. Proposed retention schedule

Proposed durations are conservative: the organisation is small, the storage cost is
negligible, and several of these records are the only evidence of who did what.

| Data class | Proposed keep | Why | Trigger |
| --- | --- | --- | --- |
| `students` registry | Indefinite (academic year + 6) | It is the product. Graduates are re-used for verification and for HESLB/tuition reporting. | Manual review at the end of each academic year |
| `feedback` + history + notes + attachments | Indefinite | Dispute and appeal record; attachments are 1 MB each in a private bucket. | Manual |
| `audit_logs` | **Indefinite — never purged** | It is the answer to "who exported the student list". A retention window shorter than the records it audits makes it useless. | Never |
| `loan_pending_access_log` | Indefinite | Same reason: it records who revealed a bank account. | Never |
| Closed `loan_batches` / `loan_batch_rows` | Indefinite | They are the immutable submission snapshot for the week they cover. Deleting one destroys the reconciliation for that week. | Never |
| `loan_edit_attempts`, `student_lookup_rate_limits`, `heslb_verification_rate_limits`, `otp_verifications`, `ru_usage_visits/sessions/receipts` | As built (15 min – 30 days) | Pure anti-abuse counters. Already self-purging. | Existing in-database logic |
| `ai_queries` | 180 days | Question text is not needed forever; the count is what the rate limit uses. | New — see §4 |
| `community_messages`, `education_feedback`, `student_cases` | Academic year + 1 | Operational records; the value decays after the year closes. | New — see §4 |
| Orphaned storage objects (attachment whose `feedback` row is gone) | 90 days after the parent row disappears | Nothing else references them. | New — see §4 |
| Exports produced by staff (CSV/XLSX on their own devices) | Out of scope of the database | Cannot be enforced from here. Covered by policy, not by code. | Policy |

### What must never be deleted automatically

- `audit_logs`, `loan_pending_access_log`.
- `loan_batches` where `sent_at is not null`, and every `loan_batch_rows` belonging to them.
- `students`, `profiles`, `leadership_positions`.
- Anything referenced by a closed batch snapshot.

---

## 3. Backups — what exists and what to verify

### 3.1 Database

Supabase backs up every project automatically. Confirm **which** tier this project is on,
because the recovery options differ:

| Plan | Default | Recovery |
| --- | --- | --- |
| Free | Daily backup, ~7-day window | Restore to a *new* project, then copy data across. No point-in-time recovery. |
| Pro | Daily backups + Point-in-Time Recovery (PITR) | Rewind to any second inside the configured window (28 days by default). |

Verify it (Dashboard → **Database → Backups**, and **Settings → PITR**):

1. A backup for the most recent day exists and its size is plausible (compare with last week).
2. PITR shows an *enabled* state and a window that covers the start of the current semester.
3. The backup is in a **different region/project** from the one you are restoring into, if you
   intend it as disaster recovery rather than an undo button.

### 3.2 Schema and migrations (the part that is already backed up by git)

The database is reconstructible from this repository:

- `supabase/schema.sql` — baseline.
- `supabase/migrations/002 … 038` — every change, in order, never rewritten in place.

This is a *schema* backup, not a *data* backup. It restores an empty, correct database.

### 3.3 Storage

Buckets: `rucu-documents` (public), `leader-photos` (public), `feedback-attachments`
(**private**), `announcement-images` (public), `parliament-photos` (public).

Storage objects are covered by the same Supabase project backups as the database metadata,
but treat any object you cannot afford to lose as needing its own copy: it is a file, so a
plain scheduled download to an encrypted drive is a valid and cheap second copy.

### 3.4 The site itself

GitHub Pages serves `main`. Git history *is* the backup; `git log --stat` answers "what
changed". There is no separate deployment step to back up.

---

## 4. If the proposal in §2 is approved

Each item below is a **new** migration, numbered after `038`, never an edit to an applied
one. Nothing here has been written yet.

```sql
-- 039_ai_query_retention.sql  (example shape, not applied)
delete from public.ai_queries where created_at < now() - interval '180 days';
-- plus a comment naming the schedule and how to reverse it.
```

Prerequisites and effects for every such migration:

- **Prerequisite:** confirm `ai_queries` is only used for rate limiting and the operator
  dashboard; confirm nothing reports on questions older than the window.
- **Effect:** irreversible for the rows deleted. The rate-limit counts for affected clients
  reset, which is acceptable for a window that long.
- **Recovery:** only from a backup taken *before* the run. A `down` migration cannot bring
  deleted rows back — say so in the migration header, and never imply otherwise.
- **Runbook:** take a manual backup first (`pg_dump` or a Dashboard backup), run the
  migration in the SQL Editor, verify the row count, then note the date in the file header.

The same shape applies to community messages, first-year feedback, student cases and orphaned
storage objects.

---

## 5. Restore runbook

### 5.1 Full database restore (PITR available)

1. **Stop writes.** Take the site down or tell staff to stop; restoring under live writes
   loses everything entered during the restore.
2. Dashboard → **Database → Backups** (or **Settings → PITR**) → *Restore*.
3. Choose the timestamp: `now()` minus the outage window, to the second.
4. Wait for the project to restart. Supabase restarts the API and Auth with it.
5. Verify, in this order:
   ```sql
   select max(created_at) from public.audit_logs;     -- newest row ≈ the chosen time
   select count(*) from public.students;              -- compare with the pre-incident count
   select count(*) from public.loan_batch_rows;       -- closed batches must not shrink
   ```
6. Check the site: login works, the student verification form answers, one admin export runs.
7. Re-enable writes and tell staff the exact restore timestamp.

**Caveat:** anything written between the chosen timestamp and now is gone. That includes SMS
already sent, exports already downloaded and emails already delivered — the database cannot
recall them.

### 5.2 Full database restore (no PITR — free tier)

1. Create a **new** Supabase project (never overwrite the live one in place).
2. Run `supabase/schema.sql`, then every file in `supabase/migrations/` in filename order.
3. Restore the data: Dashboard → **Database → Backups** → download the backup, or use
   `pg_dump`/`pg_restore` against the old project.
4. Point `supabase/config.js` at the new project URL and anon key, commit, let Pages publish.
5. Set the Edge Function secrets on the new project — **they do not transfer**:
   ```bash
   supabase secrets set OTP_PEPPER="$(openssl rand -base64 48)"
   supabase secrets set STUDENT_LOOKUP_RATE_LIMIT_SECRET="$(openssl rand -base64 32)"
   supabase secrets set SMS_PROVIDER=... SMS_API_KEY=... SMS_API_SECRET=... SMS_SENDER_ID=...
   supabase secrets set AI_API_KEY=... AI_MODEL=... AI_RATE_SALT="$(openssl rand -base64 32)"
   ```
6. Redeploy every function (`supabase/functions/*/index.ts`) — secrets and functions are
   per-project.
7. Re-create the super admin (Dashboard → Auth → Add user, then the `profiles` insert in
   README §Setup step 3).
8. Verify as in §5.1 step 5–6.

### 5.3 One table only

```sql
-- Count first, always.
select count(*) from public.feedback;

-- Restore a single table from a dump file produced before the incident.
-- (Do this in a scratch schema, verify, then swap — never blind-overwrite.)
begin;
create schema if not exists restore_scratch;
-- pg_restore --table=public.feedback ... into restore_scratch
-- compare, then:
--   truncate public.feedback;
--   insert into public.feedback select * from restore_scratch.feedback;
commit;
```

Row Level Security policies live on the table, not on the rows, so they survive a truncate
and re-insert. Verify one anonymous read after the swap: the public must still see nothing it
should not.

### 5.4 Storage objects

1. Dashboard → **Storage** → the bucket → check the object still exists.
2. If it was deleted, restore the object from your own copy (§3.3). Storage is not rewindable
   by PITR in the way tables are — do not assume it is.
3. If the *row* survived and only the object is gone, the row's `url`/`path` will 404: either
   restore the object or clear the reference so the UI shows a clean "hakuna faili" state
   rather than a broken image.

### 5.5 The static site

```bash
git log --oneline            # find the last good commit
git revert <bad-commit>      # preferred: a new commit that undoes the change
git push origin main         # Pages republishes automatically
```

A `git reset --hard` and force-push is possible but discards history other people may be
reading; only do it with agreement.

---

## 6. Things this runbook deliberately does not claim

- A destructive rollback (`down` migration, `git revert` of a migration, `delete from`)
  **does not recover deleted data.** It restores structure or code. Data comes back only
  from a backup taken beforehand.
- Restoring the database does not un-send an SMS, un-ship an export, or un-publish a document
  that was already downloaded.
- Nothing here has been executed against the live project. Every step is a proposal for
  review, in line with the instruction to make no production change.

---

## 7. Approval checklist before any retention job is enabled

- [ ] The schedule in §2 reviewed and signed off by the Secretary General and the super admin.
- [ ] `audit_logs`, `loan_pending_access_log` and closed `loan_batch_rows` explicitly excluded
      from every job, in writing, in the migration header.
- [ ] A backup taken and its restore *tested* (§5.1 steps 4–6) within the last 30 days.
- [ ] The migration lives in a new numbered file; no applied migration is edited.
- [ ] The header states prerequisites, irreversible effects, and that recovery is
      backup-only.
- [ ] Row counts before and after recorded in the migration header.
- [ ] `node tests/run-all.js` green.
