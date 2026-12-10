-- Run after 029. Existing references remain valid.
begin;
alter table public.loan_challenges alter column reference set default (
 'RUCU-' || to_char(clock_timestamp() at time zone 'Africa/Dar_es_Salaam','YYYY-MM-DD')
 || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))
);
notify pgrst,'reload schema';
commit;
