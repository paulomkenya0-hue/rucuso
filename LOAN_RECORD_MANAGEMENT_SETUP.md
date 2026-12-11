# Loan record editing, deletion and visible navy accents

Apply after migration 032. Run the complete `supabase/migrations/033_loan_record_management.sql` in the RUCUSO project, then run tests and publish the frontend. No Edge Function redeployment is needed for this release.

## Students

The existing `/loan-challenges/` link now has **Tayari ulijaza? Hariri taarifa zako**. Enter the reference and the phone currently stored on that record. The phone is a knowledge check, not SMS/OTP proof of ownership. Keep the reference and phone combination private; anyone with both can open the record. A strong verified-ownership flow would need server-verified OTP or a previously linked identity.

A matching lookup returns an in-memory editing capability; it is never printed in the receipt, placed in a URL, saved to localStorage, or included in admin list/exports. Existing HLC and RUCU date references both work. Reg No, Index No, name, gender, phone and category selections may be corrected, while the unique registration/index constraints still prevent collisions. The reference is retained, and the capability rotates after every successful edit, invalidating older editing sessions. Use the updated phone for future reopen attempts.

The user must confirm the details and accept terms again. A successful save clears/hides the form and shows the existing success popup. Bad credentials do not reveal which part was wrong. The lookup allows ten requests per reference in fifteen minutes; negative results are JSON errors so the limiter's increments commit instead of rolling back. A private RLS-protected ledger stores a reference hash and count/window, not a phone. Old windows are cleaned on later lookups, and at most 20,000 distinct active reference buckets are admitted. This is not per-IP bot protection or a DDoS guarantee; someone knowing a reference can temporarily exhaust its lookup allowance.

Closing intake still prevents saves/edits. Existing private lookup RPCs retain their own grants; raw table access is not opened.

## Authorized ministry staff

On `/admin/loan-challenges/`, each row has **Futa rekodi**. Loans minister/deputy and super admin may delete; students, other ministries, secretaries and ordinary admins cannot. Cancel the confirmation to leave it unchanged. The server requires both row ID and reference, writes an audit event, deletes the row in the same transaction and refreshes the list/counts. Audit details contain the record ID/reference and staff identity, not student phone, name, index or capability.

Deletion is permanent for that record. The old reference no longer opens it. The student may register again and receive a new reference. Export anything needed before deletion; the action is not a soft archive and the audit event is not a copy of the form.

## Colour

The previous CSS matched the live public CSS at the time of read-only inspection: the earlier contrast changes had been delivered, but intentionally retained grey/cream styling. This release adds visible navy headings/buttons, pale blue selected cards and accent borders while retaining white/milk surfaces. A separate light heading token in dark mode avoids turning navy button backgrounds pale. Stylesheet and affected script URLs get a new cache version.

## Validation

- `node tests/run-all.js`: all existing suites plus contrast/security gates.
- Optional synthetic PostgreSQL engine: `RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/loan-record-management-postgres.integration.js`.
- Tested original/new phone lookup, hidden capability, rotation, identity corrections, duplicate collisions, bad tokens, committed guess limits, intake closure, staff authorization, audited deletion and registering after deletion.
- UI tests cover reopen/prepopulation/reconsent, saving as an edit, deleting after confirmation and cancel without a delete request. No real student submissions or deletions were performed.
