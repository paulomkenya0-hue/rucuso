# RUCUSO - Send All Remaining SMS

Apply migration 044 in the existing production Supabase project before publishing. It replaces only the atomic claim function; it never deletes or rewrites existing history. Unknown recipients remain quarantined by their hashes; submitting and unresolved legacy batches still block sending. A credit is conservatively reserved for each unknown, in addition to the 10-credit reserve. The 990-attempt cap is retained.

The new All option in the SMS campaign lets an authorized administrator review and select all unsent recipients in one action. Requests remain sequential, with one personalized SMS per request; keep the browser tab open. Accepted, rejected, unknown and submitting hashes are not sent again. Isolated persisted BAD_RESPONSE and explicit request rejection outcomes are skipped; transport, authorization, rate-limit and repeated errors stop the run. No automatic paid retries. Review provider delivery reports before any later retry; retrying previously attempted recipients is not implemented in this patch.

Install by extracting into the existing project, apply migration 044 via SQL Editor, deploy send-bulk-sms, commit only patch files and push main. Do not reset the database or remove the ledger. No API credentials in this patch.

Test: `node --test tests/send-all.test.cjs`. Mocked send-handler tests only; no production provider calls or database migration were executed.
