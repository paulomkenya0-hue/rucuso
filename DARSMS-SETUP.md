# RUCUSO SMS Center — DARSMS deployment

This update replaces the bulk SMS Edge Function and existing `/admin/sms/` page only. OTP settings, Android, other site modules and existing database records are not changed. The ZIP contains only changed/new source files, no backups, Git history, student data or real API keys.

## Deploy

1. Back up the working tree and check `git status --short` and `git branch --show-current`. The uploaded archive came from `feature/rucuso-native-android`; use the branch actually published by GitHub Pages (README indicates `main`). Do not merge unrelated changes blindly. Apply the ZIP to the root of that branch after checking for conflicts.
2. In the **correct RUCUSO Supabase project**, open SQL Editor and run the complete `supabase/migrations/042_darsms_batches.sql` file. It adds a private batch ledger and grants service-role read access to the existing consent register. No destructive statements. This file is idempotent. Do not run all old migrations against a live database. If using CLI migration tracking, reconcile the version in migration history after confirming the SQL ran.
3. In Git Bash, run `bash deploy-darsms.sh` from the repository. It uses existing Supabase CLI or `npx supabase`, asks for project confirmation, securely reads your DARSMS key and optional super-admin UUID, sets independent secrets and deploys only `send-bulk-sms`. It initially sets live sending OFF and caps batches at 1. The UUID can be found in Authentication > Users for the MKENYA account. If left blank, all active super-admins are allowed; set it to enforce the single user.
4. Review `git diff`, stage only the update files, commit and push the site's publishing branch. See the exact stage list in `deploy-darsms.sh` output. Open https://rucuso.online/admin/sms/ and hard-refresh. Check balance and sender approval. Run the zero-cost preview. Do not use real student data for testing without authorization.
5. To send one real test SMS, set `DARSMS_LIVE_ENABLED=true` in Supabase Edge Function Secrets, leaving `DARSMS_MAX_BATCH_RECIPIENTS=1`. The single-number field only accepts a number already eligible in the selected register. If your own phone is not on the authorized list, use the DARSMS dashboard for your own test rather than creating a false student record. Use the approved sender and verify arrival and history. For full bulk operation, set `DARSMS_MAX_BATCH_RECIPIENTS=50` after verification. Batches are sequential; a campaign can span multiple batches. Stop prevents new batches, not already accepted SMS. Disable live immediately by setting `DARSMS_LIVE_ENABLED=false`.

## Operational details

- Tuition reminders default to active HESLB beneficiaries who gave SMS consent in `tuition_signing_contacts` and match both phone and index. There is no actual signed/unsigned status in the supplied schema. General register mode is for separately authorized official notices, not a workaround for consent.
- Credit estimates use GSM-7 and Unicode segment rules, max 3 segments. Actual charging depends on DARSMS. Deduplication uses normalized numbers. The browser pre-checks the full selection; the server rechecks every batch, approved sender and balance.
- History tracks batches, provider acceptance and network delivery separately. Only the last 50 batches of the signed-in admin are displayed. Refresh is manual (one minute per batch), not automatic or scheduled. Status fetch failures do not imply a failed SMS.
- Never resend a timed-out/unknown batch until reconciling DARSMS dashboard reports; the unique request ID and unresolved-payload guard protect against duplicate submission for that batch. They cannot prevent overlapping or deliberately different campaigns. Batch ledger stores counts, payload hash and provider message IDs/statuses, not message content or phone numbers. Keep records only for necessary operational/audit purposes.
- Do not copy a DARSMS key into config.js, Git, screenshots or chats. OTP uses separate existing SMS_PROVIDER/SMS_API_KEY settings.
- No live deployment or paid SMS was performed in the authoring environment. Node tests and local TypeScript checks use mocks/stubs. Real Supabase and DARSMS integration still requires the above verification.

API reference: https://www.darsms.co.tz/sw/documentation
