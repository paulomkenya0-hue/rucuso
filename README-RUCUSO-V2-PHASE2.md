# RUCUSO V2 - Phase 2: Student experience

Requires Phase 1 assets and Node.js. This package is additive: no SQL, Supabase deployment, database schema, auth, SMS logic, consent or student data changes. It does not contain a replacement copy of any existing HTML, so later SMS changes are preserved. Run from repository root with a clean Git working tree.

```bash
unzip -o "$HOME/Downloads/RUCUSO-V2-PHASE2-UPDATE.zip"
node apply-rucuso-v2-phase2.cjs
node --test tests/rucuso-v2-phase2.test.cjs
git diff --check
git status --short
```

Review changes, then stage only the intended update files and changed HTML. Commit/push only after the checks pass. Phase 1 announcement and its expiry remain unchanged.

## Scope
- 10 public services: HESLB, tuition signing, pending disbursement, loan challenges, pending loan, loan review, education, community, study and sports. Menu links to actual existing paths.
- 14 targeted form IDs: progress counts visible, enabled required controls containing values, not validated records. Existing handlers decide whether the information is valid and whether a request can be submitted. No form values are stored in browser storage or sent by this module.
- Loading indicator follows the existing handler's submit-button disabled state; known status messages receive presentation styling. Offline notice reflects navigator.onLine (not a test of Supabase connectivity). The original validation/error/success messages remain authoritative.
- 31 admin/leader/staff pages receive the scoped layer, including 5 legacy admin consoles. Existing table-only DIV wrappers receive horizontal scrolling and keyboard focus. Complex tables and layouts are not restructured.
- No new student account dashboard, no announcement manager, no PWA or analytics in this phase.

## Verification
8 Node tests passed. Installer modified 41 eligible HTML pages on the Phase 1 snapshot and 0 on a second pass. Browser smoke test used actual tuition-signing markup/scripts with local styles/scripts inlined and a mocked RPC response (network navigation was blocked by the test environment). At 390px and 1440px: no horizontal document overflow; service menu, progress, loading, validation error and successful mock receipt passed. This is not a production test or a full admin regression suite. Test real pages after deploy, including admin authentication, CSV preview, and SMS controls without initiating live sends. Use test data only; do not create duplicate student records.

Rollback: revert the Phase 2 commit with git revert, then push. Do not revert unrelated SMS/backend commits.
