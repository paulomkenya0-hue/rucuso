# Loan admin search

Apply after migration 033. Run `supabase/migrations/034_loan_admin_search.sql` in the RUCUSO SQL Editor before publishing the updated frontend. No Edge deployment is needed.

On `/admin/loan-challenges/`, enter a name, Reg No, Index No, phone or reference in **Tafuta mwanafunzi**, then click **Tafuta** or press Enter. Several words may appear in any order (for example first and last name without the middle name). Matching is case-insensitive and literal: `%` and `_` are not wildcards. Maximum query length: 100 characters.

Search runs in Postgres over the complete register, before pagination. It combines with the selected group and retains the existing 200-row cursor/creation-cutoff pagination. Clear-search keeps the selected group. The loaded-result count reflects the current query/group; the top group totals remain whole-register totals and are labelled accordingly.

Excel uses the applied search query, captured once at export start. Group export uses the selected group; all-groups export searches Wote and partitions those matching students into Wote/SIMS/Ada/BOOM/TRANSFER/CONTINUOUS sheets. Click Tafuta before exporting newly typed text. Like the previous export, a creation cutoff is not an atomic snapshot of concurrent edits/deletions.

Only the existing authorized Loans minister/deputy and super-admin can call the new search RPC. Anonymous users, students and unrelated ministries remain denied. No tracking capability is included in results. Raw table permissions and the previous list RPC are unchanged.

Validation: `node tests/run-all.js`. Optional synthetic database test: `RUCUSO_PGLITE_PATH=/path/to/@electric-sql/pglite node tests/loan-record-management-postgres.integration.js`. The engine test checks all five lookup fields, word order, group intersection, authorized/denied roles, literal metacharacters, long-query rejection and paging beyond 200 rows with a new record excluded by the captured cutoff. UI tests check a row beyond page one, matching Excel export, no-result feedback and clearing search. No live records were queried.
