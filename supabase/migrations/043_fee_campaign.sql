-- One-off January 2027 fee reminder. No raw recipient names or numbers stored.
begin;
alter table public.rucuso_sms_batches drop constraint if exists rucuso_sms_batches_recipient_count_check;
alter table public.rucuso_sms_batches add constraint rucuso_sms_batches_recipient_count_check check(recipient_count between 1 and 100);
alter table public.rucuso_sms_batches drop constraint if exists rucuso_sms_batches_credits_check;
alter table public.rucuso_sms_batches add constraint rucuso_sms_batches_credits_check check(credits between 1 and 300);
create table if not exists public.rucuso_fee_campaign (
  recipient_hash text primary key check(length(recipient_hash)=64),
  actor_id uuid not null,
  kind text not null check(kind in ('leader','student')),
  state text not null default 'submitting' check(state in ('submitting','accepted','rejected','unknown')),
  provider_id text,
  created_at timestamptz not null default now()
);
alter table public.rucuso_fee_campaign enable row level security;
revoke all on public.rucuso_fee_campaign from public,anon,authenticated;
grant select,insert,update on public.rucuso_fee_campaign to service_role;
-- Atomic claim. Unknown and rejected attempts consume a slot conservatively.
create or replace function public.claim_rucuso_fee_recipient(p_hash text,p_actor uuid,p_kind text,p_balance integer)
returns text language plpgsql security definer set search_path='' as $$
declare v_state text; v_pending integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(20270105);
  select state into v_state from public.rucuso_fee_campaign where recipient_hash=p_hash;
  if found then return v_state; end if;
  select count(*) into v_pending from public.rucuso_fee_campaign where state in ('submitting','unknown');
  if v_pending>0 then return 'busy'; end if;
  if (select count(*) from public.rucuso_fee_campaign)>=990 then return 'limit'; end if;
  if p_balance-v_pending<=10 then return 'reserve'; end if;
  insert into public.rucuso_fee_campaign(recipient_hash,actor_id,kind) values(p_hash,p_actor,p_kind);
  return 'claimed';
end; $$;
revoke all on function public.claim_rucuso_fee_recipient(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_rucuso_fee_recipient(text,uuid,text,integer) to service_role;
commit;
