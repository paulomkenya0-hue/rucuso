# RUCUSO student-only SMS hotfix

This incremental update assumes migrations 042 and 043 are already applied and
DARSMS credentials are configured on the existing Supabase project. No new SQL
migration is required. Existing history is retained. No student data or keys are
included in this source archive.

## Deploy (from the existing repository)

1. Turn off live sending while updating (both flags).
2. Extract the ZIP into the existing repository. Deploy `send-bulk-sms` to the
   same Supabase project, commit only the files in this patch, and push the
   existing publishing branch. Refresh the browser.
3. Import the original candidate CSV with `reg,index,phone` (990 students,
   2023-2025). Review the records that pass the existing HESLB and consent checks.
   Each batch has at most 100, starts with no recipients checked, and sends only
   the selected students. `{NAME}` is resolved server-side from the verified
   consent record. Each personalized message must fit one SMS segment.
4. For a prior ambiguous single-recipient legacy batch, find the actual message
   ID in DARSMS reports (ask provider support if not exposed). Open "Hakiki SMS ya
   awali iliyofika bila kutumwa tena". Enter the website batch UUID, the provider
   message ID, and the exact original SMS text. Confirm only after reviewing the
   provider report. The endpoint checks delivery status, recipient, timestamp,
   and original payload hash. It records the confirmed delivery and excludes
   that phone from the fee campaign. This performs only a read against DARSMS,
   never another SMS send. Keep unresolved submissions locked. Do not delete
   ledger entries or manually mark arbitrary messages delivered.
5. Once reconciliation and preview succeed, enable both live flags with batch
   limit 100. Select one authorized new recipient first, verify history and
   balance, then proceed with other manually reviewed groups. Credits are
   checked before each personalized submission. The existing SQL claim enforces
   at most 990 recorded recipients and a 10-credit minimum reserve. Previous
   sends or tests reduce the actual available campaign capacity.

## Changes

- Remove leadership lookup and leadership sending from the fee campaign.
- Hide the old general composer, disable its paid `send` route, retain its
  history and delivery refresh. Other website leadership pages remain intact.
- Accept DARSMS `messageIds` and `message_ids`, plus explicit singular ID for
  one recipient. Missing or invalid IDs remain ambiguous; no blind retries.
- Log safe response shape diagnostics only, without phone, key, or message.
- Recover a confirmed delivered legacy single-recipient batch without resend.

## Verification

Node mock gateway tests cover documented and alternative response shapes,
invalid IDs, ambiguous responses, GSM-7/Unicode and balance/sender checks.
JavaScript syntax checks passed. Live DARSMS send and browser/Supabase database
integration tests require the user's deployment. The real POST response that
caused the error has not been captured, so the parser fix is not a guarantee
that every provider response will be recognized.
