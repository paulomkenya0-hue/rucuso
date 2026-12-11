# Weekly loan batches

Apply migration 035 after 034 on the RUCUSO database. Existing records are unsent: the migration copies ALL existing records into the first batch as new registrations and leaves its sent status empty. Installation seeds the first batch as of migration time, including when installation is after Friday closing. It activates the schedule once; rerunning preserves subsequent manual pauses.

The server accepts submissions and edits Monday 08:00 until Friday 17:00 Africa/Dar_es_Salaam (Friday 17:00 excluded). Weekend access cannot bypass this by changing JavaScript. No cron or Edge Function deployment is needed. Super admin can pause intake; resuming does not override the timetable.

Each registration/index number remains globally unique. Register once; use the same reference and phone to reopen and edit. Same-week edits update that week's entry. Edits in a later week appear as corrections, not new registrations. An unchanged save creates no new correction. Closed batches retain their original snapshots even after later edits or deletion of the current record.

Admin defaults to the current batch and NEW registrations. Download corrections separately through Marekebisho. Zote deliberately includes both. Rejista yote shows current records across weeks and is NOT the new weekly delivery. Search and group selection also filter the exported Excel. Downloading does not mark a batch sent. After actually sending all required new/correction files, mark the closed batch Imetumwa. This records status only and sends no messages.

The first batch may already be closed if installation occurs after Friday 17:00; export it normally. Intake resumes Monday 08:00. Closed snapshots are retained, with no automatic purge. Deleting a current record does not erase previously closed deliveries.

Private data remains behind ministry/super-admin authorization and RLS. Reference plus phone recovery is a knowledge check, not SMS OTP. Existing recovery throttling is 10 requests per reference per 15 minutes, not a universal penetration-test limit. Supabase Auth rate limits are separate; this release does not inspect or change the live project's Auth limits. No system is guaranteed hackproof.

Validation: run node tests/run-all.js. Optional isolated PostgreSQL coverage: install @electric-sql/pglite and set RUCUSO_PGLITE_PATH to its package directory before running node tests/loan-batches-postgres.integration.js. Never run synthetic student tests against production. Reload the site after deployment with Ctrl+Shift+R.
