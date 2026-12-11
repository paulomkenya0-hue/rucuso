# RUCUSO: Hero polish and anonymous usage counters

## Files and installation

Run the supplied Python installer from the root of Desktop/rucuso. It makes a backup and checks conflicts before applying. Run supabase/migrations/036_public_usage_counters.sql once in the RUCUSO Supabase SQL Editor, then run node tests/run-all.js and publish the changed files. Never place a service_role key in the browser. This uses the existing RUCUSO_CONFIG SUPABASE_URL and SUPABASE_ANON_KEY, through two narrow REST RPCs; it does not alter student authentication.

HTML integration is in index.html: the counter section follows the four priority service cards. CSS loads after rucuso-polish.css. js/public-usage.js loads after the existing configuration and homepage scripts. Hero stat icons preserve the dynamically populated heroLeaders/heroServices/heroAnnouncements/heroMinistries IDs; no counts are hardcoded.

## Meaning of the numbers

- Total sessions: distinct random session identifiers since this migration was installed; no historic backfill.
- Today/hour sessions: distinct sessions with activity within the Tanzania day or current hour. A returning session can appear in a later day/hour while remaining one total session.
- Active: session heartbeat received within five minutes. This is approximate presence, not a count of logged-in students.
- Clicks: tracked UI activations accepted by the server; counts are for the homepage, not every page of the site.
- Session ID is stored in sessionStorage. It survives a refresh in the tab and rotates after 30 minutes without visible-page activity; other tabs/devices can be other sessions. Storage restrictions can cause extra sessions on reload. Sessions are not verified unique people.

## Live behaviour

An accepted click sends its event immediately and refreshes aggregate counts. Other visible clients refresh every 15 seconds: this is polling, not a WebSocket subscription. A visible page heartbeats every 60 seconds. Hidden tabs stop polling/heartbeats. Active estimates can remain present for five minutes after someone leaves.

If configuration, migration or network is unavailable, visitor totals show a dash and the label explicitly says LOCAL SESSION ONLY. The two click counters then show that tab's interactions. Those local counts are never presented as global totals. On reconnection, queued events are retried using their original IDs and global counts replace local values. At most 100 pending events are kept in sessionStorage. Navigation sends a keepalive request; delivery is best effort. If a request is interrupted, retries occur when the visitor returns to the homepage. Offline events accepted later count at SERVER RECEIPT time, not the original offline click time.

## Duplicate and abuse controls

Only one delegated click listener is installed. Mouse and keyboard use the same click event; synthetic clicks are ignored. Events within 600 ms are debounced. Database primary key (session_id,event_id) and a per-session row lock prevent retried/concurrent copies from incrementing twice. Server click cooldown is 500 ms and a session is capped at 120 accepted clicks per hour. Heartbeats do not count as clicks. Raw tables use RLS and no client grants; public functions return aggregate counts or a small accepted/rejected result. Function search_path is fixed; action labels are allowlisted.

These are anonymous approximate usage counters. Someone can create new random session IDs or send HTTP requests directly: frontend checks and per-session limits are not a bot firewall. Do not use these totals as evidence of verified students or for billing. If abuse becomes material, put ingestion behind an Edge Function with managed rate limiting/challenges before relying on the numbers. No names, registration/index numbers, form values, leader IDs, full URLs or chat text are sent by this code. IPs are not stored by this application; hosting/Supabase infrastructure can have its own logs. A privacy notice is included.

## Extend tracked actions

Existing selectors cover priority cards, service cards, leader cards, parliament cards, important link cards and AI. Add data-ru-action="link" to another chosen anchor, or data-ru-action="track" to a tracking button. Allowed actions: find_services, track, ai, service, leader, parliament, link. Do not add tracking to student forms or send personal text as an action. If adding to another public page, include the same CSS/markup/script AFTER its configuration; explicitly update the scope description if tracking more than the homepage.

## Database history and retention

ru_usage_visits stores per-session hourly buckets and counts; ru_usage_receipts stores deduplication IDs and generic action categories. Counts use server time, with day boundaries in Africa/Dar_es_Salaam. There is no automatic purge in this version. Adding retention later must preserve aggregates and account for deduplication replay. Do not manually clear receipts while expecting old request IDs to stay deduplicated.

## Testing

node tests/run-all.js includes client behavioural coverage. Optional isolated PostgreSQL integration: install @electric-sql/pglite outside the repo and set RUCUSO_PGLITE_PATH to that package directory, then run node tests/public-usage-postgres.integration.js. It tests anon/authenticated raw-table denial, invalid actions, duplicate requests, cooldown, cap, heartbeat presence, Tanzania midnight bounds and repeat migration. It never connects to production. Interactive mobile/browser layout review remains needed after deployment.
