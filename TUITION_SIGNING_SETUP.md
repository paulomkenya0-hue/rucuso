# RUCUSO — ukumbusho wa kusaini ada, 2026/2027

## Kuanzisha

1. Run installer kutoka kwenye root ya Desktop/rucuso. Hufanya backup na hukataa conflicts badala ya kuandika juu ya mabadiliko yako.
2. Run supabase/migrations/037_tuition_signing_contacts.sql kwenye Supabase ya RUCUSO. Inategemea mfumo wa akaunti/ruhusa za Mikopo (migrations 024, 026, 027 na 032). Haina utegemezi wa counter 036.
3. Run node tests/run-all.js, stage kwa python tools/stage-tuition-signing.py, commit na push. Hakuna Edge Function mpya inayohitajika.
4. Baada ya deployment, link ya wanafunzi ni https://rucuso.online/tuition-signing/ na ya orodha ni https://rucuso.online/admin/tuition-signing/ . Hakiki kwenye simu/browser; fomu haijatumwa kwenye production kwa majaribio.

## Matumizi

Ni orodha TOFAUTI na loan-challenges na loan-pending. Anayehusika ni mnufaika ambaye tayari amewekewa ada; taarifa ni alizosema mwanafunzi mwenyewe, si uhakiki wa moja kwa moja wa HESLB. Link haihitaji Google login. Majina yenye angalau sehemu tatu, Index ya S/P moja (mfano S5230.0178.2021), Reg No RU/BAFIT/2024/007, jinsia M/F na simu ya tarakimu 10 06/07 hukaguliwa browser na database. Reg No na Index kila moja haziwezi kujirudia ndani ya orodha hii. Usajili hauzuiwi kwa sababu ya kuwepo kwenye orodha ya zamani ya changamoto za mkopo.

Mwanafunzi huthibitisha kuwa tayari amewekewa ada na hukubali SMS za ukumbusho/ufuatiliaji tu. Baada ya kuhifadhiwa hupewa kumbukumbu ADA-2026-27-…; fomu hufutwa na kujificha. Retry ndani ya ukurasa hutumia UUID ileile kuzuia kurudia ikiwa mtandao ulikatika baada ya database kuhifadhi. Usajili mwingine kwa utambulisho uleule huonesha error kubwa nyekundu. Mwanafunzi awasiliane na Wizara kwa marekebisho/kuondolewa; hakuna public lookup inayotoa taarifa za watu.

Waziri na Naibu wa Mikopo pamoja na super admin pekee wanaruhusiwa kuona, kutafuta, kupakua na kufuta rekodi. Katibu, wizara nyingine, ordinary admin, mwanafunzi, akaunti iliyozimwa au yenye must_change_password hawaruhusiwi. Inatumia route ya loan_pending_settings iliyopo. Raw tables zina RLS na hakuna read/write grant kwa anon/authenticated; RPC ndiyo mpaka wa ruhusa. Public submit haithibitishi mmiliki wa Reg No/Index au simu kupitia OTP, na si kinga kamili ya bot. Fomu haina API ya kutuma SMS yenyewe.

Excel hupakua ORODHA YOTE bila search na inafuata cursor mpaka mwisho, si watu 200 pekee. Ina local phone na 255 phone kama maandishi, hivyo zero haipotei na formula input haitatekelezwa. TXT ya SMS ni namba tofauti zisizojirudia, moja kwa mstari, mfano 255622222222. Hakiki simu na ridhaa kabla ya kuingiza kwenye mfumo wako wa SMS. SMS provider, gharama, ratiba na delivery receipts hazijaunganishwa katika release hii.

Super admin anaweza kufunga/kufungua fomu; hii haifuati Friday batch ya changamoto za mkopo. Delete ya rekodi husajiliwa audit bila kuweka majina/phone kwenye details za audit. Hakuna automatic purge katika toleo hili. Wizara inaweza kuondoa rekodi kwa ombi la mwenye taarifa. Orodha ni ya mwaka 2026/2027; release hii haijengi kampeni mpya kwa kila awamu ya ada. Mwanafunzi asisubiri SMS kufanya hatua za kusaini/kuthibitisha zinazohitajika.

## Vipimo

node tests/tuition-signing.test.js na node tests/run-all.js.
Optional PostgreSQL: install @electric-sql/pglite nje ya repo, set RUCUSO_PGLITE_PATH kwenye package hiyo kisha node tests/tuition-signing-postgres.integration.js. Vipimo hutumia data bandia ndani ya database isolated; havifungui Supabase live. Vinakagua permissions, formats, ridhaa, duplicates, retries, search literal, export ya 606 rows, deletion audit na migration inayorudiwa.
