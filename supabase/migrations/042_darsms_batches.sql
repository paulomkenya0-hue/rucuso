-- Private batch ledger: no phone numbers, names or message bodies.
begin;
create table if not exists public.rucuso_sms_batches (
  id uuid primary key,
  actor_id uuid not null,
  payload_hash text not null,
  source text not null check (source in ('tuition','register')),
  recipient_count integer not null check (recipient_count between 1 and 50),
  credits integer not null check (credits between 1 and 150),
  state text not null check (state in ('submitting','accepted','rejected','unknown')),
  provider_batch_id text,
  statuses jsonb not null default '{}'::jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  refreshed_at timestamptz
);
create index if not exists rucuso_sms_batches_created on public.rucuso_sms_batches(created_at desc);
create unique index if not exists rucuso_sms_unresolved on public.rucuso_sms_batches(actor_id,payload_hash) where state in ('submitting','unknown');
alter table public.rucuso_sms_batches enable row level security;
revoke all on public.rucuso_sms_batches from public, anon, authenticated;
grant select,insert,update on public.rucuso_sms_batches to service_role;
grant select on public.tuition_signing_contacts to service_role;
commit;
