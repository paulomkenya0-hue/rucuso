# Loan challenges: SIMS, tuition and BOOM

## Install

Apply the patch, then run `supabase/migrations/028_loan_challenges.sql` in the
RUCUSO Supabase SQL Editor, after migration 027. Run `node tests/run-all.js` and
commit/push the frontend and migration. No Edge Function deployment is required.
This module does not modify the old pending-cheque/bank-account form.

Public link: `/loan-challenges/`. Private roster: `/admin/loan-challenges/`.
The homepage and super-admin sidebar link to it; the leader's **Majukumu na Inbox
Yangu** gains a card through the database's portal overview. It reuses the Loans
ministry selected in `/admin/ministry-routing/`. The responsible active minister,
deputy minister and super admin can read/export; secretaries, other ministries,
ordinary admins and students cannot list records. No client has direct table
access, including staff. All roster operations use guarded RPCs.

## Intake and guidance

The instructions name all three eligible challenges, ask students to follow RUCU
and HESLB procedures, submit accurate details once, select all relevant groups,
and save their receipt/secret. They do not invent a regulation, deadline, fee,
payment date or promise of successful disbursement. Beneficiary status and loan
conditions are self-reported; there is no HESLB/SIMS database integration.

Required fields: full name with at least three parts; Form Four Index Number
`S5230.0178.2021` or `P5230.0178.2021` (one letter, four/four/four digits and dots);
RU registration number such as `RU/BAFIT/2024/007`; independent checkboxes for
missing SIMS allocation, missing tuition disbursement, missing BOOM disbursement;
and phone number **last**, ten digits beginning `06` or `07`. Both beneficiary
confirmation and consent must be true. Whitespace is normalized and identifiers
uppercased before validation; no ID digits are guessed or padded. The database
independently enforces formats. No bank/card numbers, PINs or documents are asked.

Each student has one row with a unique registration and unique index number.
Any of the seven nonempty checkbox combinations is allowed. Duplicate submission
cannot overwrite an existing record or reveal its secret. The student receives
a reference and unguessable UUID tracking token to reopen and update that row.
Registration/index numbers are immutable through this public capability; verified
identity corrections or lost-secret support must go through the ministry/admin.
The token is not put into a URL or browser storage. Existing records may be marked
**all resolved**, clearing current group membership but remaining in Wote.

Only super admin can open/close intake. Closure blocks both new submissions and
updates but preserves secret-protected reads and staff exports. The shared limit
is 1,000 new submissions per Dar es Salaam calendar day, not per-IP throttling.
The singleton settings row serializes duplicates and closure against intake.

## Excel and totals

All counts are unique rows. Each group counts the selected independent flag, so
group totals may sum to more than Wote. Admins can export one selected group or
one .xlsx workbook with **Wote, SIMS, Ada, BOOM**. Multi-sheet exports fetch Wote
once and partition that same result, keeping overlapping entries consistent.
Lists/exports use 200-row cursor pages and a creation-time cutoff so new inserts
do not duplicate earlier pages. Concurrent student edits can still be reflected
at different instants across a long export; this is not an atomic DB snapshot.
Excel values are inline text cells: leading zeros survive and user text cannot
become an Excel formula. The generated ZIP/OOXML uses no CDN/dependency.

## Verification

The normal test runner includes form/receipt/update behavior, independent groups,
06/07 and ID validation, closed intake, denied roster access, multi-page exports,
DOM wiring and four-sheet XML/ZIP checks including overlap and leading zeros.
A separate local Postgres-engine integration uses fabricated data only:

```
RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/loan-challenges-postgres.integration.js
```

It checks every checkbox combination, database formats/types, secrets, duplicate
protection, immutable identity, resolution, minister/deputy/super permissions,
wrong-ministry/secretary/admin denial, cursor paging, closure and migration retries.
No live student database was read or changed during development.
