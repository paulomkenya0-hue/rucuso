# RUCUSO V2 Phase 4 — Forest / Emerald + production readiness

This additive update changes the visual identity across the shared public, service, login and administration pages. It does not replace application HTML, JavaScript, SQL, authentication, permissions, service worker, or SMS delivery logic. The new colors are a proposed visual identity, not a claim about official RUCU branding.

## Install (Git Bash, after phases 1–3)

Start with a clean working tree and no running SMS campaign. Do not overwrite or discard unrelated local work.

```bash
cd "$HOME/Desktop/rucuso"
git status --short
unzip -o "$HOME/Downloads/RUCUSO-V2-PHASE4-UPDATE.zip"
node apply-rucuso-v2-phase4.cjs
node --test tests/rucuso-v2-phase4.test.cjs
node audit-rucuso-v2-phase4.cjs
git diff --check
git diff --stat
```

Review any audit warnings before publishing. It is read-only and returns a nonzero exit status if Git is unavailable, suspicious tracked filenames are found, or an eligible page lacks the new CSS. It does not inspect secret contents, verify hosting exclusions, or certify security.

```bash
git add -u
git add css/rucuso-v2-phase4.css apply-rucuso-v2-phase4.cjs audit-rucuso-v2-phase4.cjs tests/rucuso-v2-phase4.test.cjs README-RUCUSO-V2-PHASE4.md
git diff --cached --stat
git commit -m "RUCUSO V2 Phase 4 forest theme and readiness checks"
git push origin main
```

Refresh with Ctrl+Shift+R. No Supabase migration or function deploy is required. If the release must be rolled back, revert the Phase 4 commit only after reviewing later changes. Do not restore old SMS data or run a database reset.

## What changes
- Emerald/forest and warm neutral surfaces, amber deadline highlights, accessible focus styling.
- Light split homepage hero, existing campus photo, 2×2 live summary tiles, rounded cards and consistent form styles.
- Shared admin/sidebar/analytics styling; PWA manifest colors and page theme color.
- Referrer meta policy on pages without an existing policy (admin: no-referrer, public: strict-origin-when-cross-origin).
- No new browser dependency, tracking, network request, or caching of private records.
- Existing Phase 1 deadline remains Jan 5 2027 00:00 EAT, based on device time. No additional announcement is inserted.

## Production checklist — still required
1. Inspect GitHub Pages publishing source and ensure RUCUSO-BACKUPS, environment files, raw exports, Android signing keys and internal artifacts are never public. Do not upload any student CSV to a public repo. If credentials were ever published, revoke/rotate them; removing a file is not sufficient.
2. Verify Supabase RLS, RPC/Edge Function authorization and MFA using authorized test accounts. Keep service-role and DARSMS secrets server-side. Verify only the intended superadmin can send SMS.
3. Check actual HTTP security headers and CSP. This patch preserves existing CSP to avoid breaking current inline scripts. A meta CSP is not equivalent to full HTTP header hardening.
4. Verify SMS reconciliation and credit controls without sending a bulk campaign as a smoke test. Confirm unknown is not failed.
5. Test mobile navigation, theme switching, login/logout, student forms and admin CSV previews. Confirm PWA offline page works and private data is not cached.
6. Verify encrypted backups and perform a restore drill in a separate environment. Establish uptime/error monitoring without sending student PII to monitoring services. Record baseline Lighthouse scores before performance changes.

## Verification
Tested against the previously supplied rucuso.zip with the three V2 installers applied: 47 eligible pages, 48 files changed (including manifest); second run 0. Ten unit tests passed. Static Chromium rendering at 1440 and 390 pixels showed no document horizontal overflow. Navigation to localhost was blocked by browser policy, so preview was generated from existing HTML and local CSS with scripts disabled, sample navigation and notice, no API requests; not an end-to-end browser test. Live source may differ. No production deployment or production security assessment was performed.
