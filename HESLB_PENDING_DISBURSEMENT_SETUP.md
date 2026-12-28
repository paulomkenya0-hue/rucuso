# RUCUSO — usajili wa muda: wasiopokea malipo ya kwanza ya HESLB (2026/2027)

## Kuanzisha

1. Run supabase/migrations/041_heslb_pending_disbursement.sql kwenye Supabase ya RUCUSO. Inategemea `is_heslb_manager()` (migrations 008/009/032), `audit_logs` na `log_data_access()` (migration 038). Haina utegemezi wa 037 (ukumbusho wa ada) wala 040 (usajili wa wanufaika), na haibadilishi migration yoyote iliyotayarishwa awali — 041 inaongeza table, function na grant mpya tu.
2. Run node tests/run-all.js, stage kwa python tools/stage-heslb-pending-disbursement.py, commit na push. Hakuna Edge Function mpya inayohitajika.
3. Baada ya deployment, link ya wanafunzi ni https://rucuso.online/heslb-pending-disbursement/ na ya orodha ni https://rucuso.online/admin/heslb-pending-disbursement/ . Hakiki kwenye simu/browser; fomu haijatumwa kwenye production kwa majaribio.
4. Hakiki kwamba migration 038 bado imepo (041 inaunda upya `log_data_access()` na kesi mpya ya dataset `heslb_pending_disbursement`, body ya 038 haibadilishwi). Kama 038 haijatumwa bado, 041 haitumiki.

## Matumizi

Hii ni fomu YA MUDA pekee, tofauti na usajili wa wanufaika wa HESLB (heslb-beneficiaries), ukumbusho wa ada (tuition-signing) na changamoto za mkopo (loan-challenges). Hakuna table mpya zinazoingiliana na zilizopo; heslb_beneficiaries, heslb_beneficiary_registrations, tuition_signing_contacts, loan_pending_samples na loan_challenges haziguswi.

Fomu ya umma inakusanya taarifa NNE pekee: majina matatu kamili, Form Four Index Number, Registration Number ya chuo na jinsia (MALE/FEMALE), pamoja na uthibitisho WAWILI wa hali: (1) bado hujapokea malipo ya kwanza, (2) mkopo bado haujahamishwa. Hakuna simu, email, programu, benki wala kiasi cha mkopo. Majina, Reg No na Index hupandishwa HERUFI KUBWA browser na database (`full_name=upper(full_name)` CHECK), kila field ni lazima, na kila error inarudisha sentensi moja inayoelekeza.

Reg No inapokea programu yoyote halali ya RU (`RU/<programu>/<mwaka>/<namba>`, mfano RU/BAFIT/2025/0001 au RU/FASS/2024/0123), si BAFIT pekee. Form Four Index ni `S1234.0001.2000` au `P1234.0001.2000` (S au P moja tu) na inathibitishwa TOFAUTI na Reg No. Hali zote mbili lazima zithibitishwe kabla ya kutuma; kujaza fomu si uthibitisho wa malipo, uidhinishaji wa mkopo wala uhakiki wa HESLB.

Kumbukumbu ni `HPD-2026-27-…`. Reg No na Index kila moja haziwezi kujirudia ndani ya orodha hii; jaribio la pili la utambulisho uleule (UUID ileile) hurudisha kumbukumbu ile ile bila kurekebisha rekodi, na mabadiliko ya taarifa kwenye UUID ile ile hukataliwa (`REQUEST_CHANGED`). Rekodi HAIJAONDOLEWA wakati wowote — kufunga fomu ni flag tu (`is_open`), hakuna tarehe ya mwisho iliyowekwa kwenye mfumo wala purge.

Ruwusa: orodha, utafutaji, export na onyo la majina yanayojirudia ni kwa `is_heslb_manager()` — super admin, Waziri/Naibu wa Mikopo na admin wenye `manage_heslb_beneficiaries`. Kufunga/kufungua fomu ni super admin PEKEE na husajiliwa kwenye `audit_logs`. Public (anon) ina RPC mbili tu: bendera ya wazi/imefungwa na submit iliyothibitishwa; haitakiwi kusoma, kuhesabu, kuhariri wala kuondoa rekodi nyingine. Table zote mbili zina RLS bila policy na revoke ya grant; RPC ndiyo mpaka wa ruhusa, na kila RPC huangalia geti upya server-side. Export yote hupakua orodha YOTE (cursor mpaka mwisho, si kurasa 200 pekee) na kuhifadhiwa kwenye audit kwa dataset `heslb_pending_disbursement`.

Excel ina safu SABA (S/N, majina, Index, Reg No, jinsia, kumbukumbu, tarehe) kwa inline text cells — hakuna formula, hakuna CDN. Orodha ni taarifa binafsi; faili lina miongozo ya sekta tu na lisishirikiwe na wahusika wasio na ruhusa.

## Vipimo

node tests/heslb-pending-disbursement.test.js na node tests/run-all.js.
Optional PostgreSQL: install @electric-sql/pglite nje ya repo, set RUCUSO_PGLITE_PATH kwenye package hiyo kisha node tests/heslb-pending-postgres.integration.js. Vinakagua migration inayorudiwa (041 mara mbili), uhifadhi kwa HERUFI KUBWA, validation ya Reg No/Index, duplicates na idempotent retry, rufaa za anon/staff, orodha/utafutaji/onayo la authorized, kufunga kwa super admin bila kupoteza rekodi, na kesi mpya za export audit. Data ni bandia ndani ya database isolated; hazifungui Supabase live.
