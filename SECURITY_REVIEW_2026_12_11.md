# RUCUSO security and colour review — 11 December 2026

Source baseline: ee727c0. Scope: local source review and synthetic authorization tests. No production records were queried and no attacks or submissions were sent to the live service. This is a hardening release, not a claim that the entire site cannot be compromised.

## Fixed findings

| Finding | Before | After |
|---|---|---|
| Forced password change could be skipped | `clear_must_change_password()` cleared the flag without proving a password update. Several SQL helpers and service-role Edge gates ignored the flag. | A private guard stores SHA-256 of the already-hashed Auth password when a reset/forced change starts. Clearing the flag requires a changed, nonempty Auth password hash. Pending accounts lose staff privileges in the shared SQL helpers, HESLB gate and affected Edge gates. |
| Public file writes were too broad | Storage policies from 002 allowed any active staff account to upload/replace/delete leader photos and document-library files. | Restrictive policies limit leader photos to super admin, and document writes to `manage_documents` (including super admin). Existing public reading is unchanged. |
| Reference data writes were too broad | Any active staff account could change academic years, programmes, departments and faculties through direct API calls. | Restrictive write policies require `manage_settings` (including super admin), while public reference reads remain available. |
| HESLB leader title was not checked | Any leader assigned to the loans ministry could pass the older HESLB manager checks. | SQL and Edge now require minister/deputy-minister for leader accounts. Explicit HESLB admin permission and super-admin access remain available. Other private ministry forms retain their existing stricter access rules. |

The password guard does not read or store a plaintext password. It compares fingerprints of Supabase Auth's `encrypted_password`. It proves an Auth password update occurred, not that a different plaintext password was chosen. It intentionally depends on this Auth column: test after Auth schema upgrades. Reapplying 032 does not reset existing guard baselines. Existing flagged accounts must finish a password update before receiving staff privileges.

## Colour correction

White/milk backgrounds remain. Light and dark semantic text/background tokens pass a calculated 4.5:1 contrast threshold; focus rings and control boundary tokens pass 3:1. Keyboard focus is distinct from the light decorative accent. Loan cards, popup, muted text and errors now use theme tokens to avoid light-card/dark-text-theme conflicts. These token tests are not a complete WCAG audit of every rendered page or photograph.

## Installation

1. Apply the patch on the specified baseline; preserve local changes and use the generated backup if needed.
2. Run the full `supabase/migrations/032_security_permissions.sql` in the **RUCUSO** project after 031. It changes functions, adds a private RLS-protected guard table and tightens policies; it does not delete accounts, student submissions or stored files.
3. Run `node tests/run-all.js`.
4. Deploy `leader-admin`, `send-bulk-sms`, and `rucuso-ai`, because they use the changed service-role gates. SQL alone does not update Edge Function code.
5. Commit/push the frontend and tests. Reload pages after hosting deployment.
6. In a staging project, provision a test staff user, reset its password, verify the forced-password screen, update the password through Auth, and verify normal sign-in. A baseline was taken for already-flagged accounts; an account that changed its password before migration but did not clear the flag may need one more password update.

Optional real-engine test (separate install outside the repo):

```bash
RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/security-permissions-postgres.integration.js
```

## Teacher test scope

Use a staging Supabase project and synthetic data. Give the teacher separate test roles: student, unrelated-ministry leader, loans minister/deputy, ministry secretary, explicitly permitted admin, super admin, and a forced-password account. Check each against its permitted/denied data. Verify denied write requests do not change rows/files; verify a completed forced password change restores the expected access. Use the existing private loan-form and ministry-isolation tests as regression cases. Agree on a time window and stop conditions before any live testing; do not use real student records as test material.

## Remaining limits / follow-up

- Live project grants, deployed function revisions, Auth settings, logs and backups were not inspected. Ensure migrations through 032 and the three Edge deploys actually complete.
- Public forms still have their existing validation, duplicate rules and request limits. Their global intake limits do not provide per-visitor bot protection; an Edge-based per-client limiter and a server-validated challenge are a separate next step, with keys/settings that are not present in this repository.
- Username-to-login-email resolution remains part of the existing login design and is not an anti-enumeration boundary. Supabase Auth brute-force protections and administrative MFA must be reviewed in the project settings; this release does not silently enforce MFA and lock out existing admins.
- Some pages retain broad CSP allowances for inline code/CDNs. Removing these requires converting existing inline handlers/scripts and testing those flows. Shared Edge CORS headers still reflect Origin; CORS is not an authorization check and the new authorization tests do not claim otherwise.
- GitHub Pages header controls do not replace database authorization. Security headers requiring hosting/proxy support should be configured on a capable fronting service; an HTML meta tag cannot enforce every response-header directive.

References: [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [PostgreSQL restrictive policies](https://www.postgresql.org/docs/current/sql-createpolicy.html), [Supabase database functions](https://supabase.com/docs/guides/database/functions), [Auth schema cautions](https://supabase.com/docs/guides/auth/managing-user-data).
