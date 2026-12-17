# RAPORTI YA UDAURU: USALAMA, FARAGHA NA UI/UX — RUCUSO ONLINE PORTAL

**Tarehe:** 17 Desemba 2026 (mwendo wa pili / round 2)
**Hali:** Utekelezaji wa **ndani pekee** (local working tree). Hakuna `commit`, hakuna `push`,
hakuna `merge`, hakuna `deploy`, hakuna mabadiliko ya database ya production, hakuna SMS
iliyotumwa, hakuna data ya wanafunzi iliyofutwa, hakuna siri iliyobadilishwa.
**HEAD:** `e0b72a6` — *Add tuition signing reminder registration* (bado haijabadilishwa)
**Majaribio ya mwisho:**

| Jaribio | Matokeo |
|---|---|
| `node tests/run-all.js` | **38 suites zote zimepita** (38 `*.test.js`/`*.check.js` + `syntax` + `secrets`) |
| `node tests/edge-cors-and-audit.test.js` | **32 checks passed** |
| `tests/*.integration.js` (PGlite, 10 faili) | **zote zimepita** (mpya: `audit-log-postgres` = 15 checks) |
| Uthibitisho wa kivinjari (Chrome headless) | **28/28 checks passed** |

---

## SEHEMU 1: MABADILIKO NA SABABU

### 1.1 Usalama wa upande wa server (Server-side)

| # | Mabadiliko | Sababu (kwa nini) |
|---|---|---|
| 1 | **Audit log ya export/import imewekwa upande wa server.** Kila export/import inaandika `requested` → `prepared` → `download_initiated` (export) au `requested` → `attempted` → `committed` (import), pamoja na `failed`. Kila row ina `actor_id`, `created_at`, `action`, `record_count` tu — hakuna jina, simu, akaunti au faili. | Kabla, export ya wanafunzi kulindwa na RLS lakini **hakukuwa na alama ya nani alipakua**. Hii ni *missing control*, si *vulnerability* (Sehemu 4). |
| 2 | **`log_data_access()` (migration 038)** — SECURITY INVOKER, `set search_path = public, pg_temp`, EXECUTE kwa `authenticated` pekee. Ina-validate `p_operation`/`p_dataset`/`p_outcome`/`p_record_count` **kwanza**, kisha ina-cross-check `INVALID_STAGE`, kisha ina-check ruhusa ya dataset upande wa server. | Ili kila export/import iwe na alama ya server iliyothibitisha, bila kupanua ruhusa yoyote. |
| 3 | **Refusal = `return -1`, SI `raise NOT_AUTHORIZED`.** Hii ilibadilishwa mwendo huu baada ya kipimo cha PGlite kuthibitisha kwamba `raise` hufuta (roll back) row ya `.denied` iliyokuwa imeandikwa sekunde chache kabla — refused attempt ingeachwa bila alama yoyote, ambayo ni kinyume chake cha lengo. Sasa: `.denied` inaandikwa kwanza (mara tu `is_staff()` inapotimia), kisha `-1` inarudishwa. | Kurekodi majaribio yaliyokataliwa ndilo lengo kuu la function hii. Uthibitisho: `tests/audit-log-postgres.integration.js`. |
| 4 | **`.denied` inaandikwa tu kama `is_staff()` inatimia.** Wanafunzi, akaunti zisizo hai na zinazopaswa kubadilisha password hawapati row — hawapati error tofauti pia, hupata `-1` tu. | Ni sera ile ile ya `"staff write audit"` policy. Kutoa error tofauti kungeonyesha ruhusa ambayo si ya kweli. |
| 5 | **`RucusoAPI.logDataAccess()` (`supabase/supabase-client.js:881`)** inatupa **42501 *au* `data === -1`**. Makosa mengine → `console.warn` (fail-open). | 42501 = jibu la migration ya zamani; `-1` = jibu la 038. Yote ni refused halisi na lazima isimamishe mwigomba. Makosa mengine (k.m. 038 haijatekelezwa) yasiweze kuvunja export inayoruhusiwa na RLS. |
| 6 | **`auditAccess()` (`js/community-common.js:31`)** haitupi kamwe, lakini inakumbuka refusal kwenye `auditRefused` Set (`:30`), funguo = `operation:dataset`. | Ili catch-block ya module iisiweze kuita `failed` na kuandika row ya `.denied` ya pili kwa majaribio yale yale. |
| 7 | **Outcome vocabulary imezuiwa kudanganya.** Hakuna `downloaded`, `saved`, wala `completed`. `attempted` (rows zilizosomwa) na `committed` (rows zilizoingia) ni namba **tanzu**. Server ime-cross-check `INVALID_STAGE` — export haiwezi `commit`, import haiwezi `download_initiated`. | Server haioni kivinjari kilichoandika faili kwenye diski, kwa hivyo hakiwezi kusema kilifanya hivyo. Import ya rows 500 ambazo 497 ziliingia haisomeki kama 500 zimehifadhiwa. |
| 8 | **CORS: `localhost` IMEZIMWA msingi.** `PRODUCTION_ORIGINS` = `https://rucuso.online` + `https://www.rucuso.online` pekee (`otp.ts:186`). `localhost:8000`/`127.0.0.1:8000` zinahitaji `CORS_ALLOW_LOCALHOST=true` (`:216`) au `CORS_DEV_ORIGINS="..."` (`:212`) — mbili ni **zisizoegemeana**. Origin isiyojulikana haipati `Access-Control-Allow-Origin` kabisa (hakuna 403). | Kabla ilikuwa inaakisi origin yoyote — *confirmed vulnerability*. Mwendo wa 1 ulikuwa umeongeza localhost kwenye allowlist ya production; sasa imeondolewa: tovuti ya production haijibi kivinjari cha `file://` au `localhost` bila mpangilio maalum. |
| 9 | **`AI_RATE_SALT` ni lazima (fail-closed).** `rucuso-ai/index.ts:95` `rateSalt()`; `:623-636` inarudisha 503 `AI_NOT_CONFIGURED` **kabla** ya `hashKey()`. | Kabla kulikuwa na fallback ya `"rucuso-ai"` — kioo cha wazi cha kikomo cha kiwango. |
| 10 | **SECURITY DEFINER `search_path` ilitengwa.** Kati ya function **147**, **3 pekee** hazikuwa na `set search_path`: `lookup_student(text)`, `current_ministry_id()`, `current_position()` → zote zimepiniwa (`038:202-204`). | `search_path` isiyo thabiti inaruhusu kuteka `public` schema. `current_ministry_id()` inatumika na RLS policies (`004:171-209`) — kwa hivyo **EXECUTE grants hazikubadilishwa**. |
| 11 | **`sees_all_ministries` HAIKUBADILISHWA.** Pendekezo pekee: `MINISTRY_VISIBILITY_PROPOSAL.md`. | Ni *policy decision*, si code. |
| 12 | **MFA/bot-protection imedokotewa, si kuleta.** `MFA_AND_BOT_PROTECTION.md`. | Kuleta mapema kunaweza kufunga msimamizi mkuu nje ya mfumo. Hakuna kikomo kibadilishwa, hakuna captcha. |

### 1.2 UI/UX (homepage, fomu za wanafunzi, dashibodi za admin)

| # | Mabadiliko | Sababu |
|---|---|---|
| 13 | **HEADER ILIVUNJA MPANGILIO — kasoro mpya iliyopatikana na kurekebishwa.** Kwenye 1440px, nav ilifikia `x=1983` na `.headeractions` `x=2193` — `Fuatilia`, `Toa Maoni` na `#themeToggle` zilikuwa **zimepakwa nje ya viewport na hazikuwezi kufikiwa**, na ukurasa haukuweza kusukumwa kwenda zao pia (thibitishwa kwa `window.scrollTo(600,0)` → `scrollX=0`). Sasa: `index.html:113` nav imehamishwa mwisho wa header (row yake yenyewe), `portal.css:516-523` `flex-wrap: wrap` + nav `flex:1 1 100%` + `.headeractions{margin-left:auto}`. | **Kasoro halisi (pre-existing, ilikuwepo pia kwenye HEAD)** — si matokeo ya mabadiliko yangu. Ili kitufe cha theme na menu vyote viwe vya kufikiwa kila upana. |
| 14 | **Kielelezo cha nav kilichochaguliwa kisomeke — kasoro nyingine iliyopatikana na kurekebishwa.** `.navlist a[aria-current="page"]` inapaka pill ya navy na maandishi meupe, lakini `.public-milk a:not(.btn)` (sawia ile ile, inapakia baadaye) ilirudisha rangi ya navy juu ya navy — **"Nyumbani" ilisomeka kama upande mtupu** (rgb(21,54,93) on rgb(21,54,93) = 1.0:1). Sasa: `public-milk.css:193` → `:not([aria-current])`. | Thibitishwa kwa Chrome 1440x900 **kabla** ya marekebisho. Sasa 12.23:1. |
| 15 | **Palette imewekwa sawa: navy + dhahabu/amber.** `public-milk.css:3-22` (mwanga) na `:root[data-theme="dark"]` (giza) kutoka olive/grey → navy-tinted (`--navy:#15365d`, `--gold:#e9b949`; giza `#0d1520`/`#16202e`). Icon nne za priority grid: navy mbili + amber mbili (`public-usage.css:5-6`). | Ili tovuti ionekane kama chapa moja; rangi zilikuwa zinabadilika unapobadilisha theme. |
| 16 | **Hero overlay imeimarishwa na kufanywa thabiti.** Scrini moja `linear-gradient(90deg, rgba(7,22,42,.98 → .94 → .88))`, imeandikwa **mara mbili** (`rucuso-polish.css:6`, `public-usage.css:2`). | Picha haionekani chini ya maandishi; faili linapopakia mwisho haibadiliki. |
| 17 | **Makosa ya fomu: nyekundu + HERUFI KUBWA + alama ya tahadhari.** `portal.css:942-966` (`.err` → `text-transform: uppercase`, `font-weight:700`, `::before`=⚠; `input[aria-invalid="true"]` → ukingo + ring). | Ombi la wazi la UI. **Imethibitishwa kwa kivinjari**: `text-transform=uppercase`, `color=rgb(162,29,45)`, `aria-invalid=true`. |
| 18 | **`aria-invalid` imewekwa kwenye fomu halisi.** `js/app.js:1002` (`setFieldInvalid`), `:1010` (`fbValidate`), `:1285+` (`verifyStudentLastName`). | Ili kikomo cha rangi kisipekee; screen reader na maandishi yalingane. |
| 19 | **Kitufe cha export kimetolewa nyuma ya tab.** `admin/students/index.html:49-56` → `.pagetools`. | Export ilikuwa imefichwa nyuma ya tab ya "Leta kwa Mpigo (CSV)". |
| 20 | **Kitufe cha kufuta kimefanywa wazi.** `admin/students/index.html:248` → `link--danger` + `title` + `aria-label` yenye jina. Uthibitisho wa kufuta **ulibaki** (`:342`). | Kitufe cha hatari kisichotambulika kwa jina. |
| 21 | **CTA zinazorudiana zimeondolewa.** Ghost "Fuatilia taarifa" imeondolewa kwenye hero (`index.html:182`) — ipo kwenye header, quick card, track view na footer. | Hero ilikuwa inarudia kile quick grid chini yake tayari kinarudia. **Imethibitishwa**: hero sasa ina kitufe **kimoja** pekee. |
| 22 | **Urefu wa homepage umepungua.** Onyesho la mtalii sasa nyuma ya `<details class="rv-simulated">` (`index.html:1221`) lenye lebo "simulizi — si takwimu halisi". | Kupunguza urefu **na** kutofautisha onyesho la kubuni na takwimu halisi. |
| 23 | **`onclick` iliyokufa imekaguliwa na kurekebishwa.** `index.html:1011` — `onclick('location.href=...` (sintaksisi isiyo sahihi) → `<a class="backlink" href="/admin/settings/">`. | Buggy iliyothibitishwa: kitufe kilikuwa hakifanyi kitu. |
| 24 | **Mobile: stats za hero zimeonyeshwa.** `home-2027.css:22` — `display:none` → `padding:18px`. **Imethibitishwa**: `display=block`, `height=486px`, overflow `0px`. | Kuficha maudhui kwenye simu hakulipi. |
| 25 | **Mobile: jedwali la SMS preview linazunguka.** `portal.css:2381` `#recipientList{overflow-x:auto}`. | Jedwali la namba lilivunja mpangilio. |
| 26 | **`.pagetools` ina muundo wake** (`portal.css:2434-2451`), stacking kwenye `≤560px`. | Export/vitendo visifichwe kwenye skrini ndogo. |

---

## SEHEMU 2: FAILI ZILIZOBADILISHWA (file:line)

### Faili mpya (hayakuwepo) — 8
| Faili | Maudhui (marejeleo sahihi) |
|---|---|
| `supabase/migrations/038_data_access_audit.sql` | **Maudhui yake yote yameorodheshwa chini ya Sehemu 5.1.** `log_data_access()` `:72-181`; validation `:90-114`; dataset map `:128-140`; `.denied` + `is_staff()` `:151-161`; `return -1` `:165`; grants `:183-184`; `search_path` pinning `:202-204`; comment `:209-210`; `notify pgrst` `:212`. |
| `tests/edge-cors-and-audit.test.js` | **32 checks.** CORS allowlist (inakimbia `corsHeaders()` halisi), `AI_RATE_SALT` fail-closed, muundo wa 038, **mkataba wa `-1`**, mahali pa kila msimbo wa audit, `auditRefused` dedupe. |
| `tests/audit-log-postgres.integration.js` | **15 checks** — PGlite. Inatolea SQL halisi kutoka `schema.sql`, `004`, `015`, `032`, `038`. Inathibitisha: SECURITY INVOKER + search_path, grants, `-1` refusal, `.denied inayodumu`, attribution, append-only, validation, fail-closed logging, PII isiondoke, RLS independent (EXECUTE revoked → reads bado zimepigwa), `can_manage_*` 4 (signature-only, inarudisha `false`, imeelezwa). |
| `tests/ui-consistency.test.js` | Palette, hero scrim, `.err`, upungufu wa CTA, export bar, dead `onclick`. |
| `DATA_RETENTION_AND_BACKUP_RUNBOOK.md` | Pendekezo la retention + runbook ya backup/restore. Hakuna purge imewashwa. **§5.5 (`:203-212`) tayari inatambua `git push origin main` = Pages republishes.** |
| `MFA_AND_BOT_PROTECTION.md` | Hali ya MFA/bot-protection + mpangilio (si kuleta) + upungufu wa `resolve_login_email`. |
| `MINISTRY_VISIBILITY_PROPOSAL.md` | Pendekezo la `sees_all_ministries` (Chaguo A/B/C) + makosa 2 ya dokumenti. |
| `RAPORTI_UDAURU_2026_12_17.md` | Hii ripoti. |

### Faili zilizobadilishwa — 20
| Faili | Marejeleo |
|---|---|
| `supabase/functions/_shared/otp.ts` | `:186` `PRODUCTION_ORIGINS` (2 tu), `:206` `LOCALHOST_DEV_ORIGINS`, `:211` `devOrigins()`, `:221` `isAllowedOrigin()`, `:226` `corsHeaders()` — header inaongezwa tu kwa ruhusa. |
| `supabase/functions/rucuso-ai/index.ts` | `:95` `rateSalt()`, `:623-636` fail-closed 503 kabla ya `hashKey()`, `:17` header. |
| `supabase/supabase-client.js` | `:881-907` `logDataAccess()` — hurusha kwa `42501` **au** `data === -1`; `console.warn` kwa mengine. |
| `js/community-common.js` | `:30` `auditRefused` Set, `:31-43` `auditAccess()`, `:45` inatolewa kwenye `window.RucusoCommunity`. |
| `admin/students/index.html` | export `:426` `requested`, `:471` `prepared`, `:487` `download_initiated`, `:494` `failed` (nyuma ya `auditOpened`); import `:532` `requested`, `:588` `attempted`, `:597` `committed`, `:538/:549/:616` `failed`; bar `:49-56`; delete `:248`. |
| `admin/heslb/index.html` | export `:350/:353/:362/:364`; import `:459/:461/:480/:481/:497`. |
| `js/sports-admin.js` | `:39/:41/:48/:50` (`sports_roster`). |
| `js/loan-pending-admin.js` | `:24/:26/:31/:33` (`loan_pending`). |
| `js/tuition-signing-admin.js` | `:9` (`tuition_signing`, nne ndani ya mstari mmoja). |
| `js/loan-challenges-admin.js` | `:50/:53/:55` (`loan_challenges`). |
| `index.html` | `:108-115` nav imehamishwa mwisho wa header + maoni ya kwanza; `:182` CTA moja; `:1011` backlink; `:1221` `rv-simulated`. |
| `css/portal.css` | `:516-523` header `flex-wrap` + nav row + `.headeractions{margin-left:auto}`; `:942-966` `.err` + `aria-invalid`; `:2434-2451` `.pagetools`; `:2381` `#recipientList`. |
| `css/public-milk.css` | `:3-22` palette mwanga; `:110-135` palette giza; **`:188-193` `a:not(.btn):not([aria-current])`**. |
| `css/rucuso-polish.css` | `:3-6` scrim thabiti + `background-color:#0a1a30`. |
| `css/public-usage.css` | `:2` scrim sambamba; `:5-6` icon mbili navy + mbili amber. |
| `css/home-2027.css` | `:22` hero panel inaonyeshwa kwenye simu. |
| `css/visitor-display.css` | `:4` `.rv-simulated`. |
| `js/app.js` | `:1002-1006` `setFieldInvalid`; `:1010-1055` `fbValidate`; `:1285+` `verifyStudentLastName`. |
| `README.md` | `:470-481` `sees_all_ministries` — "six" → **five**; hatua ya AI secrets (`AI_RATE_SALT` ni **lazima**); bullet ya Edge Function CORS; `:327/:341` *push = Pages publishes it*. |
| `supabase/edge-functions-README.md` | sehemu mpya `### CORS` + jedwali la allowlist (localhost **imezimwa** msingi); `AI_RATE_SALT` ni lazima; sintaksisi ya `<openssl ...>` iliyorekebishwa. |

---

## SEHEMU 3: MAJARIBIO — VILIVYOPITA / VILIVYOSHINDWA / HAIJATUMIKA

### 3.1 Vilivyopita ✅

**(a) Suite kuu**
```
node tests/run-all.js   →   all 38 suites passed
```
38 `*.test.js` / `*.check.js` (iwapamoja `edge-cors-and-audit.test.js` na
`ui-consistency.test.js`) + `syntax` + `secret`. Hakuna kilishindwa.

**(b) `node tests/edge-cors-and-audit.test.js` → 32 checks passed**
(31 za mwendo wa kwanza + 1 mpya; sehemu mpya zilizoongezwa: `return -1` ipo,
`raise NOT_AUTHORIZED` haipo, `.denied` inazuiwa na `is_staff()`, validation
inaangalia kabla ya ruhusa, `logDataAccess` inarusha kwa `data === -1`, `auditRefused`
Set inakumbuka refusal.)

**(c) Integration tests — PGlite (10 faili, zote zimepita)**
> UTOFAUTI MUKUU na mwendo wa kwanza: mwendo wa kwanza ulisema *"9 faili … hazina
> database ya ndani iliyowashwa"*. Sasa zote **zimeendeshwa** na zimepita.

```
audit-log-postgres.integration.js            → 15 checks passed         ← MPYA
education-postgres.integration.js           → passed
loan-batches-postgres.integration.js        → passed
loan-challenges-postgres.integration.js     → passed
loan-pending-postgres.integration.js        → passed
loan-record-management-postgres.integration.js → passed
public-usage-postgres.integration.js        → passed
security-permissions-postgres.integration.js   → passed
staff-routing-postgres.integration.js       → passed
tuition-signing-postgres.integration.js     → passed
```
Uendeshaji:
```bash
RUCUSO_PGLITE_PATH="C:/Users/Sazo Tronics/AppData/Local/Temp/opencode/rucuso-dbtest/node_modules/@electric-sql/pglite" \
  node tests/audit-log-postgres.integration.js
```
Kipimo hiki **kinaonyesha kwa PGlite**:
- `log_data_access()` ni SECURITY INVOKER na `set search_path = public, pg_temp`;
- `revoke … from public, anon, authenticated` + `grant … to authenticated`;
- **refusal inarudisha `-1`, na row ya `.denied` inadumu** (hii ndiyo iliyothibitisha kwamba `raise` ingefuta row hiyo);
- `actor_id` inatoka kwa `auth.uid()` (attribution sahihi);
- hakuna PII kwenye `details` (ni `record_count=` tu);
- validation (`INVALID_OPERATION`/`INVALID_DATASET`/`INVALID_OUTCOME`/`INVALID_COUNT`/`INVALID_STAGE`) inarushwa kwa wito wowote, ukiwa anonymous;
- kama EXECUTE imeondolewa, reads bado zimepigwa na RLS (audit function **haiwezi kupanua** ruhusa);
- `can_manage_*` 4 zilizosalia: **signature-only stand-ins** zinazorudisha `false` — zimeelezwa kwenye kipimo.

**(d) Uthibitisho wa kivinjari — 28/28 checks passed (Chrome headless)**
> UTOFAUTI MUKUU na mwendo wa kwanza: mwendo wa kwanza ulisema *"Haijafanyika. Hakuna
> browser iliyofunguliwa."* Sasa **umefanyika**.

Mazingira: Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) + `puppeteer-core`,
dhidi ya `python -m http.server 8000` (localhost pekee — hakuna muunganisho wa production,
hakuna login, hakuna form iliyotumwa, hakuna mutation). Picha 8 zimehifadhiwa kwenye
`C:\Users\Sazo Tronics\AppData\Local\Temp\opencode\browser-verify\`.

| # | Kipimo | Matokeo |
|---|---|---|
| 1-4 | Hero: kichwa kimeonekana, kitufe **kimoja** pekee (hakuna "Fuatilia taarifa" ya kurudia), scrim ipo, contrast ≥ 4.5:1 | PASS — `17.45:1` (myupe kwenye `rgb(10,26,48)`) |
| 5 | Desktop 1440px: hakuna overflow ya mlalo | PASS — `0px` (**kabla: `807px`**) |
| 6-9 | Desktop **1040 / 1280 / 1440 / 1920px**: hakuna overflow | PASS — `0px` kwa zote |
| 10-13 | Desktop 1040 / 1280 / 1440 / 1920px: **kila kipengele cha nav + kitufe cha header kiko kwenye skrini** | PASS — nav=14, `offscreen=[]`, `navRows=2` (**kabla: `right=1983` kwa 1440px**) |
| 14 | Kielelezo kilichochaguliwa kisomeke kwenye pill yake | PASS — `"Nyumbani"` myupe kwenye navy = **12.23:1** (**kabla: 1.0:1, navy-kwenye-navy**) |
| 15 | Sticky header imebaki fupi (1440px) | PASS — `136px` |
| 16 | Kibonye cha Tab: focus inaweka alama inayoonekana | PASS — outline `3px rgb(21,54,93)` |
| 17-19 | `#themeToggle` → giza: data-theme, rangi inabadilika, hero contrast ≥ 4.5:1 | PASS — `#f7f9fc → #0d1520`, `17.45:1` |
| 20 | `#themeToggle` → kurudi mwanga | PASS |
| 21-24 | Fomu (bila jaza): ujumbe unaonekana, HERUFI KUBWA, nyekundu `rgb(162,29,45)`, uwanja `aria-invalid=true` | PASS — zote 4 |
| 25-27 | Mobile **390×844**: hakuna overflow `0px`; `hero__panel` = `display:block`, `height=486px` (si `display:none`); kichwa cha hero kiko | PASS |
| 28 | Ukurasa wa admin bila session → kuhamishwa | PASS — `http://127.0.0.1:8000/admin/login/` |

Picha: `00-desktop-light-BEFORE-header-fix.png` (kabla), `01-desktop-light.png`,
`02-desktop-focus.png`, `03-desktop-dark.png`, `04-form-error.png`, `05-mobile-light.png`,
`06-mobile-full.png`, `07-header-1440.png`.

### 3.2 Vilivyoshindwa ❌
- **Hakuna.** Kipimo kimoja kilishindwa kati ya njia — `security-hardening.test.js`
  "light control boundary" — kwa sababu `--border-strong` mpya haikufikia 3:1;
  **ilirekebishwa** (`#7b8ba3`) na sasa inapita.
- Kasoro **mbili mpya** zilipatikana kwenye browser (si vipimo) na **zilirekebishwa**:
  header inavunja mpangilio 1440px (§1.2 #13), na kielelezo cha nav navy-kwenye-navy (§1.2 #14).

### 3.3 HAIJATUMIKA ⚠️ (na sababu)
| Kipimo / kazi | Hali | Kwa nini |
|---|---|---|
| **Uthibitisho wa kivinjari wa search / delete / export ya rows >500** | **NOT RUN** | Unahitaji login ya admin halisi (credential za production) — marufuku na kanuni za kazi hii. Badala yake: pagination/loop ya export **imehakikiwa kwa static assertions** kwenye `tests/*.test.js` (students 500/page, sports 250/page, loan-pending cursor, tuition/loan-challenges cursor) na kipimo cha `sql-structure`. |
| Uthibitisho wa RLS halisi kwenye Supabase production | NOT RUN | Hakuna muunganisho wa production uliotumika. |
| Kutekeleza migration 038 kwenye Supabase | NOT RUN | Marufuku ("hakuna migrations dhidi ya Supabase halisi"). |
| Kupakua / kusambaza Edge Functions | NOT RUN | Marufuku (hakuna deploy). |
| SMS halisi / form submission halisi | NOT RUN | Marufuku. |
| Firefox / Safari / iOS / Android | NOT RUN | Chrome pekee kilipatikana kwenye mashine hii. |
| Kipimo cha `sees_all_ministries` data halisi | NOT RUN | Inahitaji DBA (Sehemu 4.2 #1). |

**Data iliyotumika:** synthetic pekee (fixture za test + `synthetic-*` kwenye `security-hardening.test.js`).
Hakuna jina la mwanafunzi, namba ya simu au akaunti iliyochapishwa popote.

---

## SEHEMU 4: MASWALI YALIYOBAKI NA MAHITAJI (assumptions)

### 4.1 Uthibitisho / upungufu / tabia ya makususi

| Kigumu | Aina | Uthibitisho / hali |
|---|---|---|
| Export ya wanafunzi **si** inayolindwa na JS pekee | **Uthibitisho (correction)** | `students` ina RLS: `004:154-158`, ilirejeshwa `015:36-38` → `super_admin` / `has_permission('manage_students')` / `is_executive_leader()`. *Upungufu uliobaki ulikuwa audit log tu — umefungwa.* |
| CORS inaakisi origin yoyote | **Vulnerability iliyothibitishwa** | `otp.ts` (zamani `:169-178`). Imefungwa; sasa allowlist + `Vary: Origin`. |
| `AI_RATE_SALT` fallback = `"rucuso-ai"` | **Vulnerability iliyothibitishwa** | Imefungwa (fail-closed, 503 kabla ya `hashKey`). |
| `raise NOT_AUTHORIZED` ndio njia sahihi ya refusal | **Ushahidi ulibadilishwa (round 2)** | PGlite ilithibitisha kwamba `raise` **hufuta** row ya `.denied`. Sasa `return -1` + `.denied` iliyowekwa kabla. |
| Header ya desktop inafanya kazi 1440px | **Kasoro iliyothibitishwa → IMEREKEBISHWA** | `scrollWidth=2247` kwa 1440px, **sawia na HEAD** (si matokeo ya mabadiliko yangu). Sasa `0px`. |
| Kielelezo cha nav cha sasa kisomeke | **Kasoro iliyothibitishwa → IMEREKEBISHWA** | 1.0:1 → 12.23:1. |
| Hakuna audit log ya export/import | **Upungufu (missing control)** | Imeongezwa (038 + front-end). |
| Export zote hazikamiliki >500? | **Tabia inayojitahidi (tayari ipo)** | Zote 5: students 500/page; sports 250/page; loan-pending `while(rows.length<total)`; tuition/loan-challenges cursor loops. |
| `resolve_login_email()` imepewa `anon` | **Upungufu, si vulnerability iliyothibitishwa** | Inarudisha `email` ya `auth.users` kwa `username`; UI inaonyesha ujumbe mmoja, lakini mtandao/anwani anaweza kutofautisha. **Haijabadilishwa** — inahitaji Edge Function mpya + rate limiting. `MFA_AND_BOT_PROTECTION.md` §5. |
| Closed loan batches ni snapshots | **Tabia ya makususi** | `035` inahifadhi; `033` inaruhusu kufuta row ya batch **aliyefunguliwa tu**. |
| `sees_all_ministries` = posts 6? | **Makosa ya dokumenti (sasa yamerekebishwa)** | `013:129-137` inaweka **tano**. README ilisema "six" — imebadilishwa. |
| `lookup_student`, `current_ministry_id`, `current_position` bila `search_path` | **Upungufu, umefungwa** | 3 kati ya 147; zimepiniwa `038:202-204`; EXECUTE grants **hazikubadilishwa**. |

### 4.2 Upungufu uliopokelewa kwa makusudi (accepted limitations)
1. **`auditRefused` Set inakumbuka refusal kwa ukurasa mzima.** Baada ya refusal moja,
   kila wito wa baadaye wa `operation:dataset` unarudisha `false` bila kuuliza tena.
   Ikiwa ruhusa itabadilisha katika ukurasa uleule bila `reload` (k.m. baada ya
   re-login), export halali baadaye haitaandikwa audit. Set hii ni module-scoped na
   inaisha kwa `reload`. **Ilifanywa makusudi**: bila yake, catch-block ya module
   ingeandika row ya `.denied` ya pili kwa majaribio yale yale.
2. **Staff bado ana INSERT ya moja kwa moja kwenye `audit_logs`.** `logAction()`
   inategemea "staff write audit" INSERT policy. Wanafunzi/akaunti zisizo hai /
   anonymous **hawawezi** ku-insert; **hakuna daraja** linaloweza UPDATE au DELETE
   rows za audit. Kupiga marufuku staff INSERT kungevunja `logAction()` — kwa hivyo
   inapokewa kama limitation iliyoidhinishwa.
3. **`sees_all_ministries` haijabadilishwa.** Pendekezo tu.
4. **MFA haijalazimishwa.** Dokumenti tu.
5. **`logDataAccess()` ni fail-open kwa makosa yasiyo ya ruhusa.** Ikiwa 038
   haijatekelezwa, kila wito ni `console.warn` na export inaendelea. Hii ni makusudi
   (RLS tayari inalinda data), lakini ina maana: **038 lazima itumike kabla ya
   kutoa front-end** ili audit iwe halisi.

### 4.3 Mahitaji (assumptions — **hayajathibitishwa**)
1. **Data halisi ya `leadership_positions` haijuliwi.** Pendekezo linatoka kwenye seed ya `013`. Angalia:
   ```sql
   select key, sees_all_ministries from public.leadership_positions order by tier_key, rank;
   ```
2. **Mradi uko kwenye mpango gani wa Supabase (Free/Pro) haujathibitishwa.** Inaathiri PITR (runbook §3.1).
3. **Hali ya MFA/CAPTCHA kwenye dashboard haijulikani.** Angalia **Authentication → Providers → Enroll MFA** kabla ya kuchukulia `MFA_AND_BOT_PROTECTION.md` §2 kama ya mwisho.
4. **Auth rate limits za Supabase ziko kwenye kiwango cha msingi** — hazijasomwa wala kubadilishwa; ziko nje ya repo hii.
5. **Lisensing ya picha `assets/rucu-campus-hero.webp` haijathibitishwa** — `assets/RUCU_PHOTO_SOURCE.md` inasema chanzo hakithibitishi lesi.
6. **Marekebisho ya header yamehakikiwa Chrome pekee.** Firefox/Safari haijajaribiwa.
7. **Uthibitisho wa search/delete/export>500 ni static analysis tu** (Sehemu 3.3).

---

## SEHEMU 5: MIGRATIONS MPYA NA EDGE FUNCTIONS ZINAZOHITAJI KUSAMBAZWA

### 5.1 Migration mpya (1) — MAUDHUI YOTE

**Faili:** `supabase/migrations/038_data_access_audit.sql` (213 mistari, mpya, haijawekwa kwenye index)

```sql
-- 038: server-side audit for bulk export/import + the last three unpinned
-- SECURITY DEFINER functions.
--
-- WHY THIS EXISTS
-- The student registry is readable only through RLS policies (004/015), so the
-- data itself was never "protected only by JavaScript". What was missing was an
-- explicit, server-checked record that somebody *attempted* a bulk export or
-- import: admin/students/index.html downloaded the whole table and wrote no
-- audit row at all, and the only authorisation the browser performed was a
-- client-side hasPermission() call.
--
-- log_data_access() closes that. It is deliberately small:
--   * SECURITY INVOKER — the INSERT still has to satisfy the "staff write audit"
--     policy on audit_logs, so this function cannot be used to write rows that
--     the caller could not already insert directly. It adds validation and a
--     per-dataset authorisation check on top, it does not replace RLS.
--   * No data leaves it. actor_id is auth.uid(); actor_label is left NULL on
--     purpose. The only payload is record_count. No name, phone number, bank
--     account, registration number or exported row is ever written here.
--   * The outcome vocabulary separates the stages of an operation without ever
--     claiming more than the server can know:
--       requested         the operation was asked for (export and import)
--       prepared          export only: the rows were assembled in memory
--       download_initiated export only: the browser created the file and
--                         invoked its download. This is deliberately NOT
--                         'downloaded' or 'saved': the server cannot observe a
--                         browser writing a file to disk, so it must not claim
--                         that it happened, only that it was started.
--       attempted         import only: this many rows were parsed and submitted
--       committed         import only: this many rows actually landed
--       failed            it broke
--     attempted and committed are separate numbers on purpose: an import that
--     parses 500 rows and writes 497 must not read as if 500 were stored.
--
--   * Return contract — this is the part that looks wrong until you know why:
--       >= 0   the stage was authorised and one audit row was written
--       -1     the caller is NOT authorised for this dataset. A '.denied' row
--              has been written by the server first, where the caller is staff
--              enough to write one.
--     A refusal returns -1 instead of raising NOT_AUTHORIZED on purpose. An
--     exception aborts the transaction, which rolls back the '.denied' row
--     written a moment earlier — the refusal would never reach the log, and
--     recording refused attempts is the whole reason this function exists.
--     (This was not a theoretical worry: running the function against an
--     isolated PostgreSQL confirmed the row was lost until it returned -1.)
--     Callers must treat -1 as a refusal and stop; RLS on the underlying data
--     is enforced separately, so a caller that ignores -1 still reads nothing.
--
--     The '.denied' row is only written when is_staff() holds — the same test
--     the "staff write audit" policy applies — so a student, an inactive
--     account or an account that must still change its password cannot write
--     one either. Those callers get -1 and no row, which is the honest
--     outcome: there is no row for them to write with.
--
--     Invalid input still raises 22023, for every caller including anonymous,
--     so malformed requests cannot hide behind a permission check. If the audit
--     insert itself fails the error is not swallowed either: it propagates and
--     the call does not report success it did not achieve. No audit, no export.
--
-- WHAT THIS DOES NOT DO
--   * It does not change sees_all_ministries, leadership privileges, ministry
--     scoping or any existing permission. The dataset map below re-states gates
--     that already exist elsewhere; it does not widen them.
--   * It does not alter any previously applied migration.
--   * It creates no purge job. Retention is proposal-only (see
--     DATA_RETENTION_AND_BACKUP_RUNBOOK.md) and closed batch snapshots stay.
begin;

-- ---------------------------------------------------------------------
-- 1. log_data_access()
-- ---------------------------------------------------------------------
create or replace function public.log_data_access(
  p_operation text,
  p_dataset text,
  p_outcome text,
  p_record_count integer default null
) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_authorized boolean := false;
  v_rows integer;
begin
  -- Input is validated first, for every caller including an anonymous one:
  -- a malformed request is refused the same way no matter who sends it, so
  -- invalid input cannot hide behind a permission check.
  if p_operation is null or p_operation not in ('export', 'import') then
    raise exception 'INVALID_OPERATION' using errcode = '22023';
  end if;

  if p_dataset is null or char_length(p_dataset) > 64 or p_dataset !~ '^[a-z_]+$' then
    raise exception 'INVALID_DATASET' using errcode = '22023';
  end if;

  if p_outcome is null or p_outcome not in
     ('requested', 'prepared', 'download_initiated', 'attempted', 'committed', 'failed') then
    raise exception 'INVALID_OUTCOME' using errcode = '22023';
  end if;

  if p_record_count is not null and (p_record_count < 0 or p_record_count > 100000000) then
    raise exception 'INVALID_COUNT' using errcode = '22023';
  end if;

  -- Stage and operation have to agree: an export never 'commits' rows and an
  -- import never 'initiates a download'. Without this a caller could record a
  -- stage that did not happen, which is the same class of lie as claiming a
  -- file was saved.
  if (p_operation = 'export' and p_outcome in ('attempted', 'committed'))
     or (p_operation = 'import' and p_outcome in ('prepared', 'download_initiated')) then
    raise exception 'INVALID_STAGE' using errcode = '22023';
  end if;

  -- Server-side authorisation for the dataset being touched. Every branch is a
  -- helper that already guards the underlying read or write, so this can only
  -- ever match or be narrower than what RLS and the guarded RPCs allow.
  --
  -- The students branch mirrors the "authorized read students" policy in
  -- 015_executive_rbac_and_announcement_validation.sql:38 exactly --
  -- is_super_admin() OR has_permission('manage_students') OR
  -- is_executive_leader(). It names the same three conditions rather than only
  -- the first two, because an executive leader who may already read every
  -- student row must not be refused here and stamped '.denied' for a legitimate
  -- export. Restating the policy does not widen it: the read itself is still
  -- decided by RLS, independently of whether this function is ever called.
  if v_actor is not null then
    v_authorized := case p_dataset
      when 'students'           then (public.is_super_admin()
                                      or public.has_permission('manage_students')
                                      or public.is_executive_leader())
      when 'heslb_beneficiaries' then public.is_heslb_manager()
      when 'sports_roster'      then public.can_manage_sports()
      when 'loan_pending'       then public.can_manage_loan_pending()
      when 'loan_challenges'    then public.can_manage_loan_challenges()
      when 'tuition_signing'    then public.can_manage_tuition_signing()
      else false
    end;
  end if;

  if v_actor is null or v_authorized is distinct from true then
    -- A refusal is still an attempt, and it is recorded here rather than by
    -- the caller precisely because the caller is the one who must not be
    -- trusted to report the outcome. '.denied' is derived by the server and
    -- can never be sent in. The insert still has to clear the "staff write
    -- audit" policy, so it is only attempted when is_staff() says it would
    -- clear it: a student, an inactive account or an account mid-password-
    -- change has no row to write with, and gets -1 without a row rather than
    -- a different error raised by the policy. Either way the caller is refused.
    if v_actor is not null and public.is_staff() then
      insert into public.audit_logs (actor_id, actor_label, action, details)
      values (
        v_actor,
        null,
        'data_' || p_operation || '.' || p_dataset || '.denied',
        case when p_record_count is null then null
             else 'record_count=' || p_record_count::text
        end
      );
    end if;
    -- -1, not an exception: raising here would abort the transaction and roll
    -- back the row inserted just above, so the refused attempt would leave no
    -- trace at all. See the return contract at the top of this file.
    return -1;
  end if;

  insert into public.audit_logs (actor_id, actor_label, action, details)
  values (
    v_actor,
    null,
    'data_' || p_operation || '.' || p_dataset || '.' || p_outcome,
    case when p_record_count is null then null
         else 'record_count=' || p_record_count::text
    end
  );
  get diagnostics v_rows = row_count;

  return v_rows;
end;
$$;

revoke all on function public.log_data_access(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.log_data_access(text, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Pin search_path on the three SECURITY DEFINER functions that still
--    had none in their final state.
--
--    Migration 032 already pinned is_staff/is_super_admin/is_admin/is_leader/
--    has_permission/is_executive_leader, and 026 pinned track_feedback, so the
--    earlier "many unpinned functions" reading was wrong: only these three
--    remained. public, pg_temp keeps every unqualified reference resolving
--    exactly as it does today (public is already on the default path) while
--    removing the "$user" schema, which is the part that lets an attacker who
--    can create an object in a same-named schema shadow a helper.
--
--    No EXECUTE grant is changed here. current_ministry_id() is referenced by
--    the feedback RLS policies in 004, so revoking it from a role that queries
--    those tables would break the policy, not harden it.
-- ---------------------------------------------------------------------
alter function public.lookup_student(text) set search_path = public, pg_temp;
alter function public.current_ministry_id() set search_path = public, pg_temp;
alter function public.current_position() set search_path = public, pg_temp;

-- ---------------------------------------------------------------------
-- 3. Comments so the intent survives the next reader.
-- ---------------------------------------------------------------------
comment on function public.log_data_access(text, text, text, integer) is
  'Records a bulk export/import attempt in audit_logs with actor, operation, stage and record count. Stages: requested | prepared | download_initiated (export) | attempted | committed (import) | failed. No PII, and never a claim that a file reached disk. SECURITY INVOKER: the audit_logs insert policy still applies. Returns the rows written, or -1 when the caller is not authorised for the dataset (a .denied row is written first where the caller is staff); -1 rather than an exception so that refusal is not rolled back. Raises 22023 for invalid input, and propagates an audit insert failure instead of reporting success.';

notify pgrst, 'reload schema';
commit;
```

**Kabla ya kutekeleza:** hakikisha `001`–`037` zimetangulia; backup ya database ipo.
**HAIKUBADILISHI:** `sees_all_ministries`, EXECUTE grants za `current_ministry_id()`,
data yoyote, batch zilizofungwa.
**Kurudisha:** hakuna data iliyoharibika; kufuta function ni salama lakini haitarejesha
audit rows zilizoandikwa.

### 5.2 Edge Functions — ORODHA SAHIHI ZINAZOHITAJI KUSAMBAZWA UPYA

`supabase/functions/_shared/otp.ts` **haimfasilishwi pekee** — ni module ya kushirikiwa.
Kila function inayoiamua ndiyo inahitaji kusambazwa. Zote **8** zilizopo (zote zina-import `_shared/otp.ts`):

```
1. leader-admin
2. lookup-student
3. rucuso-ai          ← pia ina AI_RATE_SALT fail-closed
4. send-bulk-sms
5. send-otp
6. verify-heslb
7. verify-otp
8. verify-student
```
Idhini (kwenye terminal, **hujafanyika**):
```bash
for f in leader-admin lookup-student rucuso-ai send-bulk-sms send-otp verify-heslb verify-otp verify-student; do
  supabase functions deploy "$f"
done
```
> `_shared/otp.ts` **hajasambazwa kama function** — haimfanishwi.

**Prerequisite kabla ya `rucuso-ai`:**
```bash
supabase secrets set AI_RATE_SALT="$(openssl rand -base64 32)"
```
Kama haipo, kila ombi la AI litapewa **503 `AI_NOT_CONFIGURED`** — `js/app.js`
`aiErrorText()` itaonyesha ujumbe wa jumla na itarudi kwenye majibu yaliyojengwa
ndani (hali inayotabirika, si kukatika).

**CORS env vars (chaguo, si lazima):**
```bash
# Default: PRODUCTION_ORIGINS only — localhost IMEZIMWA.
supabase secrets set CORS_ALLOW_LOCALHOST=true        # au "1"/"yes"
supabase secrets set CORS_DEV_ORIGINS="http://localhost:5173,http://127.0.0.1:3000"
```
`CORS_DEV_ORIGINS` **haimfunguli** `localhost:8000`; swichi ni huru.

### 5.3 Mpangilio wa kutoa (sequence prepared — **haijafanyika**)

> **Ikiwa 038 haijatekelezwa:** front-end itaonyesha `console.warn` tu kwa kila wito
> wa audit na export bado zinafanya kazi. **Si hatari ya usalama** — RLS bado inalinda
> data — lakini **audit itakuwa tupu**. Kwa hivyo 038 lazima itumike **kwanza**.

1. `git diff` yote (hakuna kitu kimehifadhiwa bila idhini)
2. Backup ya database
3. **Tekeleza 038** → hakikisha `notify pgrst` imepokelewa
4. **Weka `AI_RATE_SALT`** (lazima)
5. **Sambaza Edge Functions 8** (orodha hapo juu)
6. Thibitisha CORS (§6 hatua 10)
7. **`git push origin main` = UTOLEAJI WA FRONT-END** (§6 hatua 11)
8. Uthibitisho wa mkono (§6 hatua 12)

---

## SEHEMU 6: HATUA ZA BAADA YA KUISIMAMIA (kwa mpangilio — **hakuna kilichofanyika**)

> **MALENGO MAPYA:** `git push` **SI** hatua ya mwisho ya ndani — ni **utoleaji wa
> front-end**. GitHub Pages hutolea kiotomatiki kutoka `main` (README `:327/:341`,
> runbook §5.5 `:208`). Kwa hivyo `push` inawekwa **pale inapohitajika**, si mwisho.

**A. Kabla ya kutoa (review + idhini)**
1. **Pitia `git diff` yote** — hakuna kitu kimehifadhiwa bila idhini.
2. **Pitia na kuidhinisha** `MINISTRY_VISIBILITY_PROPOSAL.md` — chagua A, B au C.
   (Hii pekee inabadilisha nani anayoona orodha ya wanafunzi.)
3. **Pitia** `DATA_RETENTION_AND_BACKUP_RUNBOOK.md` §7 (checklist ya idhini).
   **Usiwashwe purge** hadi isainiwe.
4. **Pitia** `MFA_AND_BOT_PROTECTION.md` §4 (super admin wa pili → recovery codes →
   optional → break-glass → enforced).

**B. Database + secrets (production SQL + secret — inahitaji idhini)**
5. **Backup** (Dashboard → Database → Backups; thibitisha PITR).
6. **Tekeleza migration 038** (SQL Editor au `supabase db push`).
   Hakikisha `notify pgrst, 'reload schema'` imepokelewa.
   > Uthibitisho wa ndani: `tests/audit-log-postgres.integration.js` (15 checks).
7. **Weka siri mpya:** `AI_RATE_SALT` (lazima kwa `rucuso-ai`).
   > Hakuna siri zilizoandikwa kwenye repo hii.
8. **Sambaza Edge Functions 8** — `leader-admin`, `lookup-student`, `rucuso-ai`,
   `send-bulk-sms`, `send-otp`, `verify-heslb`, `verify-otp`, `verify-student`.

**C. Uthibitisho wa production (bila kubadilisha kitu)**
9. **CORS:**
   ```bash
   curl -s -D - -o /dev/null -H "Origin: https://rucuso.online" https://rucuso.online/...   # Access-Control-Allow-Origin ipo
   curl -s -D - -o /dev/null -H "Origin: https://evil.example"  https://rucuso.online/...   # HAKUNA Access-Control-Allow-Origin
   curl -s -D - -o /dev/null -H "Origin: http://localhost:8000" https://rucuso.online/...   # HAKUNA (localhost imezimwa msingi)
   ```
10. **AI:** ombi moja bila `AI_RATE_SALT` → 503 `AI_NOT_CONFIGURED`; na kwa salt → inafanya kazi.

**D. Utoleaji wa front-end (HII NDIYO `git push`)**
11. **`git add` → `git commit` → `git push origin main`.**
    > **Hii ndiyo utoleaji.** GitHub Pages hutolea kiotomatiki kutoka `main`.
    > Kwa hivyo: **usipige `push` kabla ya hatua 5–8 kukamilika**, vinginevyo
    > watumiaji watapata front-end mpya dhidi ya API/DB ya zamani.
    > (Haijafanyika kwenye kazi hii — hakuna `commit` wala `push`.)

**E. Uthibitisho wa mkono (mtu, baada ya `push`)**
12. Uthibitisho wa mkono:
    - export ya wanafunzi kama `super_admin` na kama admin mwenye `manage_students`
      → inafanya kazi + `audit_logs` ina `data_export.students.requested|prepared|download_initiated`;
    - huyu huyo **bila** `manage_students` → **hakuna faili**, kuna row ya
      `data_export.students.denied`, na hakuna `prepared`/`download_initiated`;
    - import ya CSV yenye makosa → `attempted` > `committed` na `failed` inaonekana
      (si `completed`);
    - export >500 rows → idadi sahihi kwenye `record_count`;
    - mabadiliko ya theme (mwanga/giza) kwenye homepage;
    - fomu ya maoni: jaza bila kuchagua → ujumbe mwekundu, HERUFI KUBWA,
      uwanja umewekwa `aria-invalid`;
    - skrini ndogo (390×844): stats za hero zinapatikana, hakuna overflow;
    - kibonye cha Tab: focus ring inaonekana kwenye kila kitufe/kiungo.
    > Sehemu nne za mwisho (theme, fomu, mobile, Tab) **zimeshaonekana** kwenye
    > uthibitisho wa kivinjari (Sehemu 3.1(d)); zinahakiikiwa tena kwenye production
    > kwa sababu hashi/CDN zinaweza kuwa tofauti.
13. **Weka ratiba:** angalia `audit_logs` kila mwezi; thibitisha backup inaweza
    kurudishwa (runbook §5.1 hatua 4-6).

---

## SEHEMU 7: `git diff --stat` NA `git status`

### `git status --porcelain` (haijabadilishwa tangu mwendo wa kwanza)
```
 M README.md
 M admin/heslb/index.html
 M admin/students/index.html
 M css/home-2027.css
 M css/portal.css
 M css/public-milk.css
 M css/public-usage.css
 M css/rucuso-polish.css
 M css/visitor-display.css
 M index.html
 M js/app.js
 M js/community-common.js
 M js/loan-challenges-admin.js
 M js/loan-pending-admin.js
 M js/sports-admin.js
 M js/tuition-signing-admin.js
 M supabase/edge-functions-README.md
 M supabase/functions/_shared/otp.ts
 M supabase/functions/rucuso-ai/index.ts
 M supabase/supabase-client.js
?? DATA_RETENTION_AND_BACKUP_RUNBOOK.md
?? MFA_AND_BOT_PROTECTION.md
?? MINISTRY_VISIBILITY_PROPOSAL.md
?? RAPORTI_UDAURU_2026_12_17.md
?? supabase/migrations/038_data_access_audit.sql
?? tests/audit-log-postgres.integration.js
?? tests/edge-cors-and-audit.test.js
?? tests/ui-consistency.test.js
```
**20 faili zimebadilishwa + 8 faili mpya (untracked).**

### `git diff --stat`
```
 README.md                             | 30 ++++++++++++---
 admin/heslb/index.html                | 36 ++++++++++++++--
 admin/students/index.html             | 66 ++++++++++++++++++++++++++---
 css/home-2027.css                     |  2 +-
 css/portal.css                        | 65 ++++++++++++++++++++++++++++-
 css/public-milk.css                   | 78 ++++++++++++++++++----------------
 css/public-usage.css                  |  8 ++--
 css/rucuso-polish.css                 |  5 +++-
 css/visitor-display.css               |  3 ++
 index.html                            | 21 ++++++----
 js/app.js                             | 38 ++++++++++++++---
 js/community-common.js                | 26 +++++++++++-
 js/loan-challenges-admin.js           |  9 ++--
 js/loan-pending-admin.js              | 10 +++--
 js/sports-admin.js                    | 12 +++++-
 js/tuition-signing-admin.js           |  4 +-
 supabase/edge-functions-README.md     | 28 ++++++++++++-
 supabase/functions/_shared/otp.ts     | 64 ++++++++++++++++++++++--
 supabase/functions/rucuso-ai/index.ts | 42 +++++++++++++++++--
 supabase/supabase-client.js           | 54 +++++++++++++++++++++++
 20 files changed, 511 insertions(+), 90 deletions(-)
```
(+ faili **8 mpya** ambazo `git diff --stat` haionyeshi kwa kuwa hazijawekwa kwenye index.)

**Hali ya repository:** `git diff --cached` ni **tupu** — hakuna kilichostaged, hakuna
kilichohifadhiwa (`commit`), hakuna kilichosukumwa (`push`). HEAD bado `e0b72a6`.

---

## SEHEMU 8: DIFFS MUHIMU (kwa ukaguzi haraka)

### 8.1 `supabase/supabase-client.js` — `logDataAccess()` (mpya kabisa)
```diff
+    // Bulk export / import audit. ... The stages are:
+    // 'requested' ... 'prepared' ... 'download_initiated' ... NOT a claim that it
+    // reached disk; 'attempted' ... 'committed' ... 'failed'.
+    // There is deliberately no 'downloaded' or 'saved'.
+    //
+    // This throws only when the server says the caller may not touch this
+    // dataset — either as RPC error 42501 or, from migration 038, as the
+    // return value -1 (which is what the server sends after writing the
+    // '.denied' row, because an exception would roll that row back). ...
+    async logDataAccess(operation, dataset, outcome, recordCount) {
+      const { data, error } = await client.rpc("log_data_access", {
+        p_operation: operation,
+        p_dataset: dataset,
+        p_outcome: outcome,
+        p_record_count: recordCount == null ? null : Number(recordCount),
+      });
+      if (!error) {
+        if (data === -1 || (typeof data === "number" && data < 0)) {
+          const e = new Error("NOT_AUTHORIZED");
+          e.code = "NOT_AUTHORIZED";
+          throw e;
+        }
+        if (data == null) {
+          console.warn("data-access audit returned no value");
+          return false;
+        }
+        return true;
+      }
+      if (error.code === "42501" || /NOT_AUTHORIZED/.test(String(error.message || ""))) {
+        const e = new Error(error.message || "NOT_AUTHORIZED");
+        e.code = "NOT_AUTHORIZED";
+        throw e;
+      }
+      console.warn("data-access audit write failed:", error.message);
+      return false;
+    },
```

### 8.2 `js/community-common.js` — `auditAccess()` + refusal dedupe (mpya kabisa)
```diff
+  // ... The server answers -1
+  // (wrapped by RucusoAPI.logDataAccess as NOT_AUTHORIZED) and has already
+  // written the '.denied' row itself, so this remembers the pair and stops
+  // asking — otherwise a module's own catch block logging 'failed' after a
+  // refusal would write a second '.denied' row for the same attempt.
+  const auditRefused = new Set();
+  async function auditAccess(operation,dataset,outcome,recordCount) {
+    const key = operation+':'+dataset;
+    if (auditRefused.has(key)) return false;
+    try {
+      await window.RucusoAPI?.logDataAccess?.(operation,dataset,outcome,recordCount);
+      return true;
+    } catch (e) {
+      const raw = String(e?.code||'')+' '+String(e?.message||'');
+      if (/NOT_AUTHORIZED|42501/.test(raw)) { auditRefused.add(key); return false; }
+      console.warn('data-access audit write failed:', e?.message || e);
+      return false;
+    }
+  }
-  window.RucusoCommunity={$,el,date,error,rpc,button,labels};
+  window.RucusoCommunity={$,el,date,error,rpc,button,labels,auditAccess};
```

### 8.3 `supabase/functions/_shared/otp.ts` — CORS allowlist (kubadilishwa)
```diff
+const PRODUCTION_ORIGINS = new Set([
+  "https://rucuso.online",
+  "https://www.rucuso.online",
+]);
+// Development origins are DOCUMENTED here but never enabled by default.
+//   CORS_ALLOW_LOCALHOST=true        -> enables the two origins below
+//   CORS_DEV_ORIGINS="http://localhost:5173,..." -> enables exactly those
+const LOCALHOST_DEV_ORIGINS = [
+  "http://localhost:8000",
+  "http://127.0.0.1:8000",
+];
+function devOrigins(): string[] {
+  const explicit = (Deno.env.get("CORS_DEV_ORIGINS") || "")...
+  const flag = (Deno.env.get("CORS_ALLOW_LOCALHOST") || "")...
+  const localhostEnabled = flag === "true" || flag === "1" || flag === "yes";
+  return localhostEnabled ? [...explicit, ...LOCALHOST_DEV_ORIGINS] : explicit;
+}
+function isAllowedOrigin(origin: string): boolean {
+  if (PRODUCTION_ORIGINS.has(origin)) return true;
+  return devOrigins().includes(origin);
+}
 export function corsHeaders(req: Request): Record<string, string> {
-  const origin = req.headers.get("origin") ?? "*";
-  return {
-    "Access-Control-Allow-Origin": origin,
+  const origin = req.headers.get("origin");
+  const headers: Record<string, string> = {
     "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
     "Access-Control-Allow-Methods": "POST, OPTIONS",
     "Access-Control-Max-Age": "86400",
     Vary: "Origin",
   };
+  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
+  return headers;
 }
```

### 8.4 `index.html` — nav imehamishwa (kurekebisha header iliyovunja mpangilio)
```diff
-    <nav aria-label="Menyu kuu">
-      <ul class="navlist" id="tabs"></ul>
-    </nav>
-
     <div class="headeractions"> ... </div>
     <button class="theme-toggle" id="themeToggle" ...></button>
     <button class="hamburger" id="hamburger" ...><span></span></button>
+
+    <!-- The menu comes last in the header on purpose: it takes a full-width
+         row of its own ... all fourteen items are visible at 1040px and up
+         instead of running off the right edge (they used to reach x=1983 on a
+         1440px screen). DOM order matches the visual order, so tabbing
+         follows what is on screen. -->
+    <nav aria-label="Menyu kuu">
+      <ul class="navlist" id="tabs"></ul>
+    </nav>
```
```diff
-        <div class="btnrow"><button ...>Tafuta huduma</button><button class="btn btn--ghost" ...>Fuatilia taarifa</button></div>
+        <div class="btnrow"><button ...>Tafuta huduma</button></div>
```

### 8.5 `css/portal.css` + `css/public-milk.css` — header wrap na kielelezo kinachosomika
```diff
 @media (min-width: 1040px) { .navlist { display: flex; } }
+.siteheader__inner { flex-wrap: wrap; }
+@media (min-width: 1040px) {
+  .siteheader__inner > nav { flex: 1 1 100%; min-width: 0; }
+  .navlist { flex-wrap: wrap; row-gap: 4px; }
+  .headeractions { margin-left: auto; }
+}
```
```diff
-.public-milk a:not(.btn) { color:var(--brand-heading); }
+/* Brand links everywhere — except one that is already marked as the current
+   page. ... this rule has the same specificity but loads later, so it was
+   recolouring that label to the same navy as the pill ... */
+.public-milk a:not(.btn):not([aria-current]) { color:var(--brand-heading); }
```

---
---

# VISION YA CTO: VIPENGERE VYA BURE (free tier) KWA RUCUSO

Vipaumbele: (a) havitaji budget ya SMS/AI, (b) vinatumia kile kilichopo (Supabase free: Auth, DB, Storage, Edge Functions, Realtime), (c) vinakuza thamani kwa wanafunzi.

### A. Uhalali na faragha (identity)
1. **Passkeys / WebAuthn kwa staff** — bure ndani ya Supabase Auth, hakuna SMS, hakuna password reuse. (Hatua ya 2 baada ya TOTP.)
2. **Recovery codes za staff** — PNG/PDF inayotolewa mara moja wakati wa kubadilisha password; inazuia kufungwa nje.
3. **Sahihi (e-signature) za mwanafunzi kwa PDF** — kila submission ina token ya kufuatilia + hash; mwanafunzi anaweza kuthibitisha kwamba hali aliiwasilisha. Bure (Web Crypto).
4. **"Kivinjari hiki hakijatambuliwa"** — sessions mpya za admin zinatumwa arifa ya barua pepe (Supabase Auth hooks + Resend free tier).
5. **Sahihi ya mwisho (attestation) kwa kila export** — faili linasajiliwa na `sha256`, hash inaandikwa kwenye `audit_logs`; export yoyote inaweza kuhakikiwa kuwa si iliyobadilishwa. **(Sasa ina msingi: 038 tayari inaandika `record_count` — hatua inayofuata ni hash.)**

### B. Kazi za wanafunzi (student value)
6. **"Kitabu cha huduma zangu"** — dashboard binafsi: orodha ya huduma ulizotumia + hali yao + hatua zinazofuata (inajengwa kwenye `audit_logs` na `feedback_status_history`).
7. **Takwimu za maendeleo ya wanafunzi kwa chuo** — idadi ya maoni yaliyotatuliwa, wastani wa muda wa kujibu, kwa wizara (SQL view + chart). Bure.
8. **Rasimu (drafts)** — mwanafunzi anaweza kuhifadhi rasimu ya changamoto na kuendelea baadaye (localStorage + `student_cases.draft`).
9. **Orodha ya huduma ulizowahi kuomba (bookmark)** — kipengele chepchepe cha "Ninapendekeza hii".
10. **Kalenda ya chuo (iCal feed)** — matangazo ya RUCUSO + mikutano ya wizara kwenye Google/Apple Calendar. Bure, faili moja la `.ics`.
11. **Arifa za bidhaa (web push)** — VAPID keys + Service Worker; wanafunzi wapate tangazo la "ada imekuja" bila SMS. Bure (hakuna gharama kwa kila ujumbe).
12. **Chati ya wanafunzi yenye kiungo cha kibinafsi** — tayari ipo (`community`); ongeza "anza mazungumzo na wizara" kutoka kwenye maoni.
13. **Biblishe ya maswali (FAQ) inayoongozwa na AI ndani ya tovuti** — embeddings zilizotengenezwa mapema + vector search (pgvector ni bure). Inapunguza `AI_API_KEY` gharama.

### C. Uendeshaji wa wizara (ministry operations)
14. **Dashboard ya "saa za kujibu"** — kila wizara inaona wastani wa muda wa kujibu na orodha ya maoni yanayozidi muda. SQL view + bar chart.
15. **Auto-routing ya maoni** — `ministries.keyword` → maoni yanayopangwa kiotomatiki kwa wizara sahihi.
16. **Kuwasilisha maoni kwa wizara kwa mkupuo (bulk acknowledge)** — kuthibitisha maoni 20 kwa wakati mmoja.
17. **Ripoti ya wiki ya PDF kwa kila wizara** — Edge Function + Storage.
18. **Orodha ya "nani anaona nini" (permission explorer)** — UI inayoonyesha kwa kila kiongozi dataset anazoona, bila kuuliza DBA.
19. **Jaribio la RLS (policy test runner)** — `tests/*-postgres.integration.js` kila wiki kwenye PGlite + GitHub Actions bure. **(Sasa zinaendeshwa — 10/10 zimepita; hatua inayofuata ni CI.)**
20. **Kuunganisha `audit_logs` na `log_data_access()`** — `.denied` vs `requested` zote kwenye ukurasa mmoja wa "jaribio zilizokataliwa". Bure, SQL view tu.

### D. Data & persistence
21. **Snapshot ya wiki kwa `audit_logs`** — export ya SQL/JSON kwenye Storage kila Jumapili (bure).
22. **Data retention dashboard** — UI inayoonyesha idadi ya rekodi kwa umri bila kufuta kitu.
23. **Uthibitisho wa backup kila mwezi** — restore ya `schema.sql` kwenye project ya ndani + `count(*)`.
24. **Ufuatiliaji wa gharama (usage meter)** — `ru_usage_receipts` tayari ipo; ongeza grafu.

### E. Ukuaji na ushirikiano
25. **Kituo cha kwanza cha API (public, read-only)** — `GET /api/v1/services`, `/announcements` kwa JSON yenye CORS allowlist (tayari ipo).
26. **Programu ya mabalozi (ambassador) + referral tracking** — `ru_usage_visits` inaonyesha chanzo.
27. **Kuhamisha lugha (i18n) kamili** — kiswahili/kiingereza kwa kila ukurasa; `data-i18n` + faili moja la JSON.

**Vipaumbele 3 vya kwanza vinapendekezwa:** #19 (policy test runner — inalinda usalama; **msingi tayari uko**), #11 (web push — inapunguza gharama ya SMS kwa kila tangazo), #6 (kitabu cha huduma — thamani inayoonekana mara moja kwa mwanafunzi).

---
*Hali ya kusimama: **SIMAMA hapa.** Hakuna `commit`, `push`, `merge`, `deploy`, migration
wala mabadiliko ya production yamefanyika. Kila kilicho hapo juu ni **mpangilio tu**.*
