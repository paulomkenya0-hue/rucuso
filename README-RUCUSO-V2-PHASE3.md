# RUCUSO V2 Phase 3

## Install (Git Bash, from repository root)

Phase 1 and 2 must already be installed. Commit or back up your existing changes first.

```bash
unzip -o "$HOME/Downloads/RUCUSO-V2-PHASE3-UPDATE.zip"
node apply-rucuso-v2-phase3.cjs
node --test tests/rucuso-v2-phase3.test.cjs
git diff --check
git status --short
```

Review, then stage only the Phase 3 files and modified HTML. Commit and push. No migrations, new secrets, or Edge Function redeploy are required. The installer inserts tags only in four current HTML files and refuses to replace a different existing manifest. If a prior service worker exists on your live site, review its scope before deploying. The source archive had no existing web service worker.

## Features and limitations

- `/admin/dashboard/`: aggregate dashboard snapshot and CSV; uses existing loaded, permission-filtered figures. A dash means unavailable, not zero. Not a historical time series.
- `/admin/announcements/`: preview, schedule status using EAT, and an optional draft preset. Existing form and save RPC handle publication, permissions and dates. Expiry is inclusive (Jan 4 last visible day for a Jan 5 removal). Existing Phase 1 banner is not changed. Do not publish duplicate announcements. The preset does not automatically save or publish. Existing date-based server policies still apply; open tabs may need refresh for database announcements. Audience labels are not access controls.
- `/admin/sms/`: explicit read-only history requests (`fee_history`, `history`) and optional delivery check (`fee_status`) for up to 20 most recent accepted personalized records, sequentially, stopping on the first API error. Not a complete delivery rate. Legacy batch totals cover up to 50 batches; they are not added to personalized totals. No retry/send action and no recipient phone numbers or names in exports. Existing actor restriction and API authorization stay in force. Analytics snapshots are not live streaming.
- Homepage PWA: HTTPS/browser support required. Install prompt depends on browser eligibility; otherwise follow browser menu. Only a static offline message is cached; no student data, admin pages, API responses, or form submissions are cached by the worker. No offline transactions, background sync or push notifications. This is not a native APK. No full performance audit yet.
- Existing API must include the SMS updates through the 2023–2026 patch. Test on your deployed system before relying on figures; no production session or live DARSMS calls were used in testing.

## Rollback
Revert the Phase 3 commit (do not revert prior phases). A previously installed service worker can remain registered in browsers after reverting files. To fully retire it, first deploy a replacement at `/rucuso-pwa-sw.js` that unregisters itself and removes only caches prefixed `rucuso-offline-v3-`, then remove its registration and assets. Browser users can also clear site data (will sign them out). Do not unregister unrelated workers or clear unrelated caches.
