# Decorative Website Visitor display

This is a SIMULATED display explicitly requested by the site owner. Online, Today, Month and Total are not measured visitors, analytics, or estimates derived from traffic. The actual Supabase counter is preserved under the footer disclosure “Takwimu halisi za mfumo”. No database counts, permissions, migrations or student records change.

The display is near the bottom of index.html before the copyright. It inherits the site's light/dark palette. Its epoch is 11 December 2026 in Tanzania, with initial month balance 1,000 and total balance 10,000. First-day target is 50; later daily targets range 50–90. Today grows with elapsed time, resets at Tanzania midnight; Month resets at the start of the calendar month and Total carries forward. Online is a deterministic simulated 2–8 changing every five minutes. It is checked every 30 seconds. Identical device clocks see the same values; changing a device clock changes its displayed values. This is a date-based formula, not a shared live backend. Refresh does not reset values. No pre-epoch historical claims should be made from these numbers.

To change the starting balances edit BASE_MONTH and BASE_TOTAL in js/visitor-display.js, and change daily() to adjust daily targets. Preserve BASE_MONTH <= BASE_TOTAL. This code sends nothing to Supabase. For actual measured traffic use the preserved separate counter instead.

Installer backs up touched files and refuses conflicting changes. No SQL required. Run node tests/run-all.js before publishing; use tools/stage-visitor-display.py to stage this release. Layout still needs a real browser/mobile check.
