# RUCUSO V2 — UI/UX upgrade, phase 1

## Install
From the existing repository root, unzip the package, then run:

```sh
node apply-rucuso-v2.cjs
node --test tests/rucuso-v2.test.cjs
git diff --stat
git diff --check
```
Review changes before commit. The installer inserts two asset references and scoped body classes in existing HTML pages using `portal.css`; it does not replace whole pages. It is idempotent. No Supabase secrets, migrations, Edge Functions or SMS processing logic are changed. Existing locally edited pages are retained. Legacy pages without the shared stylesheet are intentionally untouched. If your Git working tree contains unrelated changes, commit or stash them separately first.

## Announcement
The static notice is shown from 2 January 2027, 00:00 EAT through 4 January 2027, 23:59:59 EAT. It disappears from newly loaded pages at 5 January 2027, 00:00 EAT and from open pages within 15 seconds (or upon returning to the tab). It relies on the device clock; this is a presentation rule, not a server-side deadline enforcement mechanism. The text and deadline are in `js/rucuso-v2.js`. Confirm the institution's deadline before publication. The notice links to the existing SIMS URL from the original `js/data.js`. Existing database announcements continue independently; remove any duplicate manual announcement separately.

## Scope and rollout
- Phase 1 (included): responsive homepage polish, fee/insurance notice on homepage and compatible service pages, admin/leader dashboard notice, mobile quick navigation, shared card/sidebar styling on compatible admin pages, keyboard focus, existing theme compatibility.
- Phase 2: review student task flows, shorten forms without altering validation, unify legacy admin pages, improve status and help messages, consolidate navigation using actual role permissions.
- Phase 3: extend the existing announcement manager with expiry scheduling and audit logs after reviewing schema; improve SMS delivery dashboard based on actual DARSMS status. Add PWA support only after reviewing offline caching and sensitive records. Do not cache authenticated records or SMS data.
- No standalone student account dashboard is introduced: existing public service routes are used. No invented statistics or changed access controls.

## Acceptance and QA
- Check homepage at widths 390px and 1440px; notice, SIMS link, navigation, theme, drawer, AI launcher and forms remain usable.
- Confirm notice disappears at the defined deadline. Node tests cover exact EAT boundaries.
- On staging, sign in as each existing role; verify sidebar permissions, HESLB, tuition signing, SMS selection and history. Do not send live SMS as a UI test.
- Validate on the actual deployed website before merging broader redesign. Offline rendering does not verify live Supabase data or authentication.

## Rollback
If the upgrade was committed alone, `git revert <upgrade-commit>` restores the prior UI. Do not revert later unrelated SMS updates. No database rollback is necessary.
