-- Round two: allow the original 990 slots plus 972 new recipients.
-- Preserve the existing ledger, never delete or reset a recipient state.
-- A completed unknown attempt is quarantined by its recipient hash.
-- Still serialize active submissions and reserve a credit for each unknown.
begin;
create or replace function public.claim_rucuso_fee_recipient(p_hash text,p_actor uuid,p_kind text,p_balance integer)
returns text language plpgsql security definer set search_path='' as $$
declare v_state text; v_unknown integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(20270105);
  select state into v_state from public.rucuso_fee_campaign where recipient_hash=p_hash;
  if found then return v_state; end if;
  if exists(select 1 from public.rucuso_fee_campaign where state='submitting') then return 'busy'; end if;
  if (select count(*) from public.rucuso_fee_campaign)>=1962 then return 'limit'; end if;
  select count(*) into v_unknown from public.rucuso_fee_campaign where state='unknown';
  if p_balance is null or p_balance-v_unknown<=10 then return 'reserve'; end if;
  insert into public.rucuso_fee_campaign(recipient_hash,actor_id,kind) values(p_hash,p_actor,p_kind);
  return 'claimed';
end; $$;
revoke all on function public.claim_rucuso_fee_recipient(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_rucuso_fee_recipient(text,uuid,text,integer) to service_role;
commit;
