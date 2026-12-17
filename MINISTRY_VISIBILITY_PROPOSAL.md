# Proposal: `sees_all_ministries` (cross-ministry executive access)

**Status: awaiting review. Nothing was changed.** The instruction for this pass was explicit —
do not alter `sees_all_ministries` without presenting the proposal first. This is that
presentation. Migration `038_data_access_audit.sql` does not touch it, and a test
(`tests/edge-cors-and-audit.test.js`) asserts that it never will by accident.

---

## 1. What the flag does today

`leadership_positions.sees_all_ministries` (migration `013:69`, default `false`) is the single
switch that decides which leadership posts get **cross-ministry** access. It is read by:

```sql
-- 032:76
create or replace function public.is_executive_leader() returns boolean ...
  select exists(
    select 1 from public.profiles pr
    join public.leadership_positions pos on pos.key = pr.position and pos.active
    where pr.id = auth.uid() and pr.active and not pr.must_change_password
      and pr.role = 'leader' and pos.sees_all_ministries);
```

Because it is table-driven, flipping the column changes behaviour with **no code deploy** —
which is exactly why it deserves a written decision.

### Who currently has it

Set to `true` by the `013` seed (five posts, not six — see §5):

| # | Key | Label |
| --- | --- | --- |
| 1 | `president` | Rais |
| 2 | `vice_president` | Makamu wa Rais |
| 3 | `secretary_general` | Katibu Mkuu |
| 4 | `prime_minister` | Waziri Mkuu |
| 5 | `speaker` | Spika |

Everything else is `false`, including `deputy_secretary_general`, `prime_minister_secretary`
and the three executive posts added by `016` (`attorney_general`, `deputy_attorney_general`,
`presidential_advisor`), which `016:103-106` deliberately keeps `false` so that adding a post
can never silently widen access.

### What having it grants

| Surface | Where | Effect |
| --- | --- | --- |
| Student registry (full read) | `015:38` — `is_super_admin() or has_permission('manage_students') or is_executive_leader()` | Every student row: name, registration number, phone, programme. |
| Feedback across ministries | `004:170,189,198,207` | Read reports about ministries the post does not run. |
| Announcements | `015:46,50-51`, `015:89,173`, `018:94,254` | Publish and edit. **Delete is not granted** — removal stays with `super_admin` / `manage_announcements`. |
| Parliament | `018:46` | Cross-cutting read. |
| AI assistant scope | `rucuso-ai/index.ts:167-171` | Staff get aggregate report numbers instead of only public content. |

A `super_admin` gets all of this implicitly and is unaffected by the flag either way.

## 2. The decision

**013 was written as an explicit widening** and says so (`013:106-124`):

> "The old `is_executive_leader()` in migration 004 granted cross-ministry feedback access to
> exactly two posts, president and secretary_general. The values below grant it to all six
> executive-tier posts, which is a real widening of who can read feedback about ministries they
> do not run."

So the question is: **is the wide version the intended one, or the original two-post version?**

### Option A — keep five (no change)

- **Who it suits:** a union where the President, Vice President, Secretary General, Prime
  Minister and Speaker are all expected to see the whole organisation's reports.
- **Cost:** five people can read every student record and every ministry's feedback.
- **Risk:** the student registry is the most sensitive table in the system, and this is the
  only path to it that does not require the `manage_students` permission.
- **Effort:** zero.

### Option B — narrow to two (`president`, `secretary_general`)

Restores the migration `004` intent. The switch already exists, so this is a data change, not
a code change:

```sql
-- PROPOSAL ONLY — do not run without sign-off.
update public.leadership_positions
   set sees_all_ministries = false
 where key in ('vice_president', 'prime_minister', 'speaker');
```

- **Who it suits:** the original spec, and the principle that a cross-ministry read should be
  granted on purpose rather than inherited from a tier.
- **Effect:** the Vice President, Prime Minister and Speaker stop being able to read the
  student registry and other ministries' feedback. They keep everything their own tier and
  permissions allow, and `super_admin` can always grant `manage_students` to any of them
  individually if the access is genuinely needed.
- **Risk:** if those three currently *rely* on the cross-ministry view for their daily work,
  they lose it silently — there is no UI message, the rows just stop appearing. Announce it
  first.
- **Effort:** one statement plus a announcement to three people.

### Option C — split the flag into two

Keep `sees_all_ministries` for *feedback* (the original `004` concern) and introduce a separate
`sees_student_registry` for the `015` students policy, defaulting to `false` for everyone
except `super_admin` and `manage_students`.

- **Who it suits:** the case where five executives should read union-wide reports but only
  the Secretary General's office needs the student list.
- **Cost:** a new column, a new migration, an update to `015:38`, and updates to
  `tests/leader-admin-actions.test.js:152-155` and `tests/top-leadership.test.js:15`.
- **Effort:** the only option that needs code and test changes.

## 3. What I recommend

**Option C, in two steps** — but only if the team agrees that "can see every ministry's
reports" and "can see every student's phone number" are different permissions, which in this
system they plainly are.

1. First, decide A vs B as a one-line data change (that alone is a real improvement in
   clarity, whichever way it goes).
2. Only then, if the answer is "five should see reports but not the registry", introduce
   `sees_student_registry`.

If the team wants the smallest possible change, **Option B** is a single `update` and
reverses cleanly.

## 4. What must be checked before any change

- [ ] Read `013:106-124` and `015:28-52` in full first.
- [ ] Ask each of the five posts whether they currently use the cross-ministry student list.
- [ ] Run the suite after any change: `node tests/run-all.js`. Two tests assert the current
      shape and will fail loudly by design:
      - `tests/leader-admin-actions.test.js:167` — "is_executive_leader() is table-driven and
        names the five executive posts".
      - `tests/top-leadership.test.js:15` — asserts `sees_all_ministries ... true` appears.
- [ ] Change it as a **new** data migration or as a documented one-off SQL statement. Do not
      edit `013` or `016`: both are applied, and re-running their seeds would put the wide
      values straight back (`013:147` and `016:66` use `on conflict do update`).
- [ ] Verify as three different logins afterwards: one narrowed executive, one unchanged
      executive, one `super_admin`.
- [ ] Tell the affected posts *before* the change, not after.

## 5. Two documentation defects found while checking (both fixed here, no behaviour change)

1. **README said "all six executive posts".** The seed sets `true` for **five**
   (`president`, `vice_president`, `secretary_general`, `prime_minister`, `speaker`).
   `013:114` has the same "six" wording while listing five, and `015:34` correctly says five.
   The migration comment is left as written — applied migrations are not rewritten — but
   `README.md` is corrected to match reality.
2. **README's "Not built yet" note** pointed at `013` without saying that `016` and `020`
   later added further executive/ministry posts with the flag explicitly `false`. It now
   points here instead.

## 6. Assumptions

- The five `true` values are read from the `013` seed. The **live** table was not queried —
   this pass had no production access — so if somebody has flipped a row by hand since then,
   §1 reflects the schema, not the data. Check with:
  ```sql
  select key, sees_all_ministries from public.leadership_positions order by tier_key, rank;
  ```
- The claim that `004` intended only `president` and `secretary_general` comes from `013`'s
  own commentary, not from the original specification document.
