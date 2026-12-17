# MFA and bot protection — current state, and what is proposed

**Status: documentation only. Nothing in this file is enforced, and no authentication,
captcha or rate-limit setting was changed to produce it.** Enforcing any of it prematurely
can lock the last super admin out of the portal, so the sequence in §4 matters more than the
technology in §3.

---

## 1. What exists today (verified)

| Control | Where | Notes |
| --- | --- | --- |
| Supabase Auth email + password | `supabase/supabase-client.js:109` `adminLogin()` | Passwords are hashed by Supabase; the app never stores one. |
| Username → email resolution | `resolve_login_email()`, migration `004:127`, granted to `anon` | See §5 — this is the one weak spot in the login path. |
| Forced first-password change | `must_change_password` + `staff_password_change_guards`, migration `032` | Server-side: the guard compares the SHA-256 of the *already hashed* Auth password, so a user cannot clear the flag without actually changing the password. |
| Inactive accounts | `profiles.active` checked in `is_staff()`, `is_super_admin()` etc. (`032:56-80`) | A deactivated account fails every helper and every policy, not just the UI. |
| Per-student SMS OTP | `send-otp` / `verify-otp` / `lookup-student`, migrations `006`, `012` | Rate-limited per phone number and per client address, HMAC'd so no address or number sits in the clear. |
| Anti-abuse rate limits | `student_lookup_rate_limits`, `heslb_verification_rate_limits`, `loan_edit_attempts`, `ru_usage_*` | Enforced in the database, so the browser cannot bypass them. |
| Audit trail | `audit_logs`, `loan_pending_access_log`, and from migration `038` `log_data_access()` | Records actor, time, operation, outcome, count. |
| RLS on every table | `supabase/schema.sql` + migrations | The real boundary; the guard only hides markup. |

## 2. What does **not** exist

- **No MFA on admin/leader login.** A password is the only factor.
- **No CAPTCHA / bot protection** on any public form: student verification, feedback,
  study-hub submissions, student cases, community chat, sports registration, loan-pending
  intake, tuition-signing contacts.
- **No login throttling inside this codebase.** Supabase Auth applies its own global limits;
  the app adds none for staff login.
- **No IP allowlist, no device recognition, no session binding** beyond Supabase's own
  refresh-token rotation.

Verified by searching the whole tree for `captcha`, `turnstile`, `recaptcha`, `mfa`, `totp`,
`two factor`: no implementation, no configuration, no dependency.

## 3. Options, if it is wanted

### 3.1 MFA for staff

| Option | Cost | Effort | Notes |
| --- | --- | --- | --- |
| **A. Supabase Auth native MFA (TOTP)** | Free tier includes it | Low | The app already uses Supabase Auth; no new dependency. Works with any authenticator app. |
| B. WebAuthn / passkeys | Free | Medium | Phishing-resistant, but needs an HTTPS origin (already true) and a fallback path. |
| C. SMS OTP as a second factor | Paid (SMS) | Medium | Reuses the existing provider, but costs money per login and is the weakest of the three. |
| D. Do nothing | Free | — | Acceptable only while the admin count and the blast radius stay small. |

Recommended if adopted: **A**, with **B** as a later upgrade.

### 3.2 Bot protection

| Option | Cost | Where it would go |
| --- | --- | --- |
| **Cloudflare Turnstile** | Free tier | Public forms only: student verification, feedback, study hub, student cases, sports, loan pending, tuition signing. |
| Supabase Auth CAPTCHA (hCaptcha/Turnstile) | Free tier | Staff login only — it protects the sign-in endpoint, not the public forms. |
| Server-side proof-of-work / stricter quotas | Free | Tighten the existing database rate limits; already the pattern used elsewhere in this repo. |

Turnstile is the only one that costs nothing and adds no per-request fee, and it can be made
invisible so it never blocks a student on a slow connection.

## 4. Proposed enforcement order (deliberately not done yet)

Enforcing in this order avoids the only catastrophic failure — losing the last super admin.

1. **Create the second super admin first.** Two active `role='super_admin'` profiles, both
   tested, before anything is required.
2. **Issue and store recovery codes** for each staff account (printed/stored offline).
3. **Enable MFA in *optional* mode** for a full semester. Measure how many staff have
   enrolled; do not enforce while enrolment is low.
4. **Add a break-glass procedure** in writing: a documented, super-admin-only way to disable
   MFA for an account, tested before enforcement.
5. **Flip to enforced** for `role in ('super_admin','admin')` only, leaving `leader` optional
   until the leadership team has enrolled.
6. **Add Turnstile to public forms** last, with the "always pass" key available for local
   development so `python -m http.server 8000` keeps working.

Every step is a settings change in the Supabase dashboard plus, for steps 3 and 5, a small
change to `admin/login/index.html` and `js/auth-guard.js`. Steps 1–4 need no code at all.

### Explicitly out of scope for this pass

- No MFA was enabled, no enrolment was required, no recovery codes were generated.
- No captcha was added, no site key or secret key was committed.
- No Supabase Auth setting (MFA, CAPTCHA, session length, redirect URLs) was modified.
- `admin/login/index.html` and `js/auth-guard.js` are unchanged.

## 5. Related finding to fix before or with MFA: username resolution

`resolve_login_email(text)` is `SECURITY DEFINER` and granted to **`anon`** (`004:142`). It
returns the Auth email for a username, or `NULL` for an unknown/inactive one.

- **Classification: missing control, not a confirmed vulnerability.** For an unknown
  username the client stops with `BAD_LOGIN`; for a known one it proceeds to
  `signInWithPassword`, which fails with "Invalid login credentials". The two paths are
  written to render the same message, so there is no *user-visible* oracle through the UI.
- **What is real:** an attacker watching their own network traffic or timing the responses
  can tell the two apart, because only one of them makes a second request to
  `/auth/v1/token`. That is username enumeration at the network level, and it also discloses
  the email address belonging to a username.
- **Proposed fix (not implemented):** move the resolution behind an Edge Function that
  performs the sign-in server-side and returns only success/failure, rate-limited per client
  address with the same HMAC pattern as `lookup-student`. Then revoke `anon` from
  `resolve_login_email`. That changes the login flow, so it needs its own review and its own
  tests — it is deliberately not bundled into this pass.

## 6. Assumptions

- Supabase's own Auth rate limits and email confirmation settings are assumed to be at
  project defaults; they were not read or changed, and they live outside this repository.
- Whether the project is on the Free or Pro plan was not verified (it affects PITR, see
  `DATA_RETENTION_AND_BACKUP_RUNBOOK.md` §3.1). It does not affect anything in this file.
- "No MFA" is asserted from the absence of any implementation in this repository. If MFA has
  been enabled directly in the Supabase dashboard, that would not be visible here — check
  **Authentication → Providers → Enroll MFA** before treating §2 as authoritative.
