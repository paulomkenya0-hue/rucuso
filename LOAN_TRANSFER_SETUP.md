# TRANSFER — Mkopo haujahamishiwa RUCU

Apply this patch after the loan challenge module and form-feedback update.
Run the full `supabase/migrations/029_loan_transfer.sql` in the RUCUSO Supabase SQL Editor AFTER 028, then deploy the frontend with git push. No Edge Function deployment is needed.

Public form: /loan-challenges/ (same link). Choose TRANSFER, fill three names, index, RUCU registration number, gender M/F, and phone starting 06/07 (10 digits). No previous-college field. Existing registrants reopen using their reference and secret, add TRANSFER and gender, then save.

Admin: /admin/loan-challenges/ — select TRANSFER and Excel ya kundi hili. All-groups export now has Wote, SIMS, Ada, BOOM, TRANSFER sheets. One student can select several groups; Wote counts once. Gender is required for TRANSFER; pre-existing rows are retained with gender unset. Duplicate reg OR index is still blocked. Data access remains Loans minister/deputy and super admin only.

Validation: node tests/run-all.js. Optional isolated Postgres engine: RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/loan-challenges-postgres.integration.js. Uses fabricated data only.
