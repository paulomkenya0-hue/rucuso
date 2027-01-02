# RUCUSO SMS - 2023 to 2026

Apply after migration 044. Pause live sending before applying migration 045 or deploying. This patch allows registration years 2023, 2024, 2025 and 2026. The existing hash namespace and ledger are deliberately unchanged, so previously attempted numbers (accepted, rejected, unknown or submitting) remain excluded. No automatic paid retry is added. The per-import limit remains 990; the new CSV has 972 rows. The cumulative ledger cap is increased from 990 to 1962 (990 + 972); unknowns still count against the cap and reserve one additional credit each, beyond the existing 10-credit reserve. History is paginated to avoid truncation after 1000 entries.

1. Stop any active send in the browser and wait for the in-flight request to finish. Disable DARSMS_LIVE_ENABLED and DARSMS_FEE_CAMPAIGN_ENABLED in the existing Supabase project.
2. Extract ZIP into the repository, apply supabase/migrations/045_fee_expand_2026.sql in SQL Editor, then deploy send-bulk-sms and publish the changed HTML on main.
3. Upload verified HESLB records only. Import RUCUSO-SMS-972.csv into SMS Center; check eligibility and first-name previews. Do not commit CSV files containing student data.
4. Re-enable live flags only after verification and checking balance, approval and unresolved submissions. Send to one authorized recipient first. Use the existing Send All controls afterwards; keep the browser open.

The new default template is one GSM-7 segment for all 972 names in the supplied review CSV (139-148 units after substitution); actual database names are rechecked at send time. The deadline and HESLB statement require administrator approval.

Run `node --test tests/send-all.test.cjs tests/darsms-gateway.test.js tests/fee-2026.test.cjs` using Node 22+ (with stripTypeScriptTypes support). Tests are local mocks; no provider request, database migration or live deployment has been executed.
