# Walioomba mkopo bila kupata — Cheti cha Kifo / TASAF

## Kuanzisha

Run installer kutoka root ya Desktop/rucuso. Hufanya backup ya faili zinazoathiriwa na hukataa conflicts. Run supabase/migrations/039_unfunded_loan_review.sql kwenye Supabase ya RUCUSO. Inategemea can_manage_tuition_signing() ya migration 037 na routing ya Mikopo iliyopo; haibadilishi migration 038 au Edge Functions. Run node tests/run-all.js, kisha python tools/stage-loan-review.py, commit na push baada ya ukaguzi wako. Hakuna Edge Function mpya au SMS inayotumwa.

Baada ya deployment: https://rucuso.online/loan-review/ kwa wanafunzi; https://rucuso.online/admin/loan-review/ kwa orodha. Homepage na dashboards zina viungo vipya. Hakuna tarehe/saa ya kufunga iliyowekwa kwa kubahatisha; super admin afunge kupitia ukurasa wa admin wakati unaotakiwa.

## Nani ajaze

Aliyeomba HESLB 2026/2027 lakini hajapata, ambaye aliambatanisha cheti cha kifo kwenye maombi au ni mnufaika wa TASAF na aliweka taarifa hizo kwenye maombi. Chagua moja au yote yanayokuhusu. Hii ni orodha tofauti na challeng­es, pending na tuition signing. Hakuna rekodi za zamani zinazobadilishwa au kuchukuliwa kuwa ustahiki umehakikiwa.

Fields: majina yenye angalau sehemu tatu, Form Four Index S1234.0001.2021 au P1234.0001.2021 (si S/P zote), Reg No RU/BAFIT/2024/007, jinsia M/F na simu ya tarakimu 10 06/07. Ridhaa na uthibitisho wa kuomba bila kupata vinahitajika. Browser na database hukagua fomati. Unique Reg No NA unique Index zinazuia kujaza tena; retry ya ombi lilelile ndani ya ukurasa hutumia submission UUID ileile.

## Kumbukumbu na screenshot

Baada ya kuhifadhi mwanafunzi hupewa kumbukumbu ya alama 10 za uppercase letters/numbers, mwanzo RU, mfano RU9A6B2C3D. Database hukagua uniqueness na kujaribu namba nyingine ikikutana na iliyopo. Hii ni namba ya kufuatilia, si password ya kusoma taarifa. Fomu hujifuta na kujificha baada ya mafanikio.

Success panel humwambia afungue sehemu ya Demographic ya maombi yake ya HESLB na kutuma screenshot pamoja na kumbukumbu kwa Waziri wa Mikopo, WhatsApp 0795207729. Button hutumia https://wa.me/255795207729 na ujumbe wenye kumbukumbu pekee kuhusu utambulisho; mwanafunzi aambatanishe picha mwenyewe na abonyeze Send. Website haitumi screenshot/ujumbe kiotomatiki na haihifadhi picha. Kufungua WhatsApp hakubadilishi status ya uhakiki. Password, PIN na OTP visiombwe.

## Admin na Excel

Waziri/Naibu wa Mikopo na super admin pekee. Makatibu, ordinary admins, wanafunzi, viongozi wa wizara nyingine, inactive na must_change_password accounts hawaruhusiwi. Raw tables zina RLS na hakuna client grants. Reuses permission gate na ministry route ya Mikopo iliyopo.

Rekodi inaanza pending. Baada ya kulinganisha screenshot ya WhatsApp na rekodi/kumbukumbu, mhusika anaweza kubonyeza NIMEHAKIKI SCREENSHOT; hii ni uamuzi wa mhusika, si automated HESLB verification. Anaweza pia kuweka INAHITAJI KUFUATILIWA. Verification change, deletion, intake pause na export pages zina audit logs kwenye server. Logs hazina majina, simu au screenshot. Hakuna public list/lookup ya taarifa.

Search na group filters ni za browsing. EXCEL — WOTE, CHETI CHA KIFO NA TASAF hupakua orodha yote bila search, kwa cursor mpaka mwisho hata zaidi ya 500, na kuunda sheets 3. Mwenye makundi yote yupo kwenye sheets zote mbili na mara moja Wote. Excel ya kundi hufuata group pekee bila search. Excel ina Hali ya uhakiki; mhusika ahakiki/afilter status kabla ya kuwasilisha kwa Kamishina. Simu, Reg No, Index na kumbukumbu ni text cells, hivyo zero za mwanzo hazipotei na formula input haitatekelezwa. Download haimaanishi faili limehifadhiwa au Kamishina amelipokea.

Super admin anaweza kufunga fomu. Delete huondoa rekodi hii pekee; haitafuta screenshot WhatsApp, messages au nakala za Excel zilizokwisha pakuliwa. Ridhaa ya kushughulikia na kuwasilisha taarifa pamoja na maelezo ya WhatsApp imeongezwa kwenye fomu na privacy page. Retention ya toleo hili ni manual; hakuna purge.

## Verification

node tests/run-all.js includes tests/loan-review.test.js. Optional: install @electric-sql/pglite nje ya repo, set RUCUSO_PGLITE_PATH kwenye package hiyo, then node tests/loan-review-postgres.integration.js. Tests use synthetic data only. Hakuna test record iliyotumwa production. Tests cover server formats, consent, group eligibility, 10-character unique refs, duplicates, retries, role isolation, private raw rows, closure, audited manual verification/delete/export, 606-row cursor export and Excel with overlapping groups. Interactive browser/mobile checks remain necessary after installing. Public form confirms what the student says, not their identity/phone via OTP; it is not a bot firewall.

The existing audit test asserted 038 must always be the final migration; this release allows subsequent migration numbers while preserving the uniqueness and original 038 assertions.
