-- 041: TEMPORARY public data collection for HESLB beneficiaries whose first
-- disbursement has NOT arrived and whose loan has NOT yet been transferred.
-- Both conditions must hold for the student submitting.
--
-- WHAT THIS IS
-- A short-lived intake that collects exactly four student fields — full three
-- names, Form Four Index Number, university registration number and gender —
-- plus the two required confirmations from the eligibility notice. No phone,
-- no email, no programme, no bank details, no loan amount. Everything is
-- upper-cased before it is saved, and the upper case is also a database rule,
-- not only a browser convenience.
--
-- WHAT THIS IS NOT
-- It is NOT a replacement for any existing system, and it writes into no
-- existing table. heslb_beneficiaries (008, admin-managed),
-- heslb_beneficiary_registrations (040, self-registration),
-- tuition_signing_contacts (037), loan_pending_samples (024) and loan_challenges
-- (028/030) are untouched: this migration only ADDS new tables and functions.
-- No already-applied migration is modified — including 037 (tuition signing)
-- and 040 (HESLB beneficiary registration). The one function that is re-created
-- here, log_data_access(), is re-created with its 038 body byte-for-byte plus a
-- single new dataset case, because the dataset allow-list lives inside that
-- function and a deployed migration file is never rewritten.
--
-- ACCESS MODEL (mirrors 037/040)
-- Both tables have row level security enabled and ZERO policies, and every
-- grant is revoked from public/anon/authenticated: no client can read,
-- enumerate, edit or delete submissions by talking to the tables. The public
-- workflow is exactly two SECURITY DEFINER RPCs —
--   heslb_pending_disbursement_info()   (is_open only, no student data)
--   submit_heslb_pending_disbursement() (validated insert, idempotent retry)
-- Everything administrative goes through can_manage_heslb_pending_disbursement(),
-- an alias for the existing is_heslb_manager() gate (super_admin, the active
-- Loans & Empowerment minister/deputy, or an active admin holding
-- manage_heslb_beneficiaries in that ministry) — no new permission type is
-- invented. Closing the intake is super_admin-only, as in 037/040.
--
-- TEMPORARY BY CONFIGURATION, NOT BY DATE
-- The settings row's is_open flag is the only switch. There is deliberately no
-- expiry date, deadline or purge job: an administrator opens and closes the
-- exercise, and closing it deletes nothing.
begin;

-- ---------------------------------------------------------------------
-- 1. Settings (singleton) and submissions
-- ---------------------------------------------------------------------
create table if not exists public.heslb_pending_disbursement_settings(
 id smallint primary key check(id=1),
 is_open boolean not null default true
);
insert into public.heslb_pending_disbursement_settings(id)values(1)on conflict do nothing;

create table if not exists public.heslb_pending_disbursement_submissions(
 id uuid primary key default gen_random_uuid(),
 submission_key uuid not null unique,
 reference text not null unique default('HPD-2026-27-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 academic_year text not null default '2026/2027' check(academic_year='2026/2027'),
 full_name text not null check(char_length(full_name)between 5 and 150 and full_name~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'and full_name=upper(full_name)),
 registration_number text not null unique check(registration_number~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'),
 form_four_index text not null unique check(form_four_index~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'),
 gender text not null check(gender in('MALE','FEMALE')),
 first_disbursement_pending boolean not null check(first_disbursement_pending),
 transfer_pending boolean not null check(transfer_pending),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists heslb_pending_disbursement_order on public.heslb_pending_disbursement_submissions(created_at desc,id desc);

-- RLS on, no policies at all, no grants: direct table access is impossible for
-- every role. Reads and writes happen only inside the SECURITY DEFINER RPCs
-- below, which re-check authorization themselves.
alter table public.heslb_pending_disbursement_settings enable row level security;
alter table public.heslb_pending_disbursement_submissions enable row level security;
revoke all on public.heslb_pending_disbursement_settings,public.heslb_pending_disbursement_submissions from public,anon,authenticated;

-- ---------------------------------------------------------------------
-- 2. Authorization gate — an alias for the existing HESLB manager check
-- ---------------------------------------------------------------------
create or replace function public.can_manage_heslb_pending_disbursement()returns boolean
language sql stable security definer set search_path='' as $$
select public.is_heslb_manager();$$;

-- ---------------------------------------------------------------------
-- 3. Public workflow: open/closed flag, then the validated submission
-- ---------------------------------------------------------------------
create or replace function public.heslb_pending_disbursement_info()returns jsonb
language sql stable security definer set search_path='' as $$
select jsonb_build_object('is_open',is_open)from public.heslb_pending_disbursement_settings where id=1;$$;

create or replace function public.submit_heslb_pending_disbursement(p_payload jsonb,p_key uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare n text;r text;i text;g text;v public.heslb_pending_disbursement_submissions;opened boolean;
begin
 -- Normalisation happens here as well as in the browser: upper case, collapsed
 -- whitespace, single-token gender. The table CHECKs re-verify all of it.
 n:=upper(regexp_replace(btrim(p_payload->>'full_name'),'[[:space:]]+',' ','g'));
 r:=upper(regexp_replace(p_payload->>'registration_number','[[:space:]]','','g'));
 i:=upper(regexp_replace(p_payload->>'form_four_index','[[:space:]]','','g'));
 g:=upper(btrim(p_payload->>'gender'));
 if g='M'then g:='MALE';elsif g='F'then g:='FEMALE';end if;
 if p_key is null then raise exception 'INVALID_REQUEST';end if;
 if n is null or char_length(n)not between 5 and 150 or n!~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'then raise exception 'INVALID_NAME';end if;
 -- Any legitimate RU programme code is accepted, not a fixed list.
 if r is null or r!~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'then raise exception 'INVALID_REG';end if;
 if i is null or i!~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'then raise exception 'INVALID_INDEX';end if;
 if g is null or g not in('MALE','FEMALE')then raise exception 'INVALID_GENDER';end if;
 if p_payload->'first_disbursement_pending'is distinct from 'true'::jsonb or p_payload->'transfer_pending'is distinct from 'true'::jsonb then raise exception 'CONFIRMATION_REQUIRED';end if;
 -- Serialize creation/retries and intake closure; no raw table client access.
 select is_open into opened from public.heslb_pending_disbursement_settings where id=1 for update;
 select *into v from public.heslb_pending_disbursement_submissions where submission_key=p_key;
 if found then
  if v.full_name<>n or v.registration_number<>r or v.form_four_index<>i or v.gender<>g then raise exception 'REQUEST_CHANGED';end if;
  return jsonb_build_object('reference',v.reference,'already_saved',true);
 end if;
 if opened is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if exists(select 1 from public.heslb_pending_disbursement_submissions where registration_number=r)then raise exception 'DUPLICATE_REG';end if;
 if exists(select 1 from public.heslb_pending_disbursement_submissions where form_four_index=i)then raise exception 'DUPLICATE_INDEX';end if;
 insert into public.heslb_pending_disbursement_submissions(submission_key,full_name,registration_number,form_four_index,gender,first_disbursement_pending,transfer_pending)values(p_key,n,r,i,g,true,true)returning *into v;
 return jsonb_build_object('reference',v.reference,'already_saved',false);
exception when unique_violation then
 if sqlerrm ilike '%registration_number%'then raise exception 'DUPLICATE_REG';
 elsif sqlerrm ilike '%form_four_index%'then raise exception 'DUPLICATE_INDEX';
 else raise exception 'DUPLICATE_STUDENT';end if;
end;$$;

-- ---------------------------------------------------------------------
-- 4. Administrative read: search + cursor pagination + total
-- ---------------------------------------------------------------------
create or replace function public.list_heslb_pending_disbursement(p_search text default '',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());q text:=lower(btrim(coalesce(p_search,'')));data jsonb;total bigint;
begin
 if not public.can_manage_heslb_pending_disbursement()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if char_length(q)>100 or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_SEARCH';end if;
 select count(*)into total from public.heslb_pending_disbursement_submissions c where c.created_at<=cutoff and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.form_four_index,c.reference)),t)=0);
 select coalesce(jsonb_agg(to_jsonb(x)-'submission_key'-'first_disbursement_pending'-'transfer_pending'order by x.created_at desc,x.id desc),'[]'::jsonb)into data from(select c.*from public.heslb_pending_disbursement_submissions c where c.created_at<=cutoff and(p_before is null or(c.created_at,c.id)<(p_before,p_before_id))and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.form_four_index,c.reference)),t)=0)order by c.created_at desc,c.id desc limit 200)x;
 return jsonb_build_object('rows',data,'total',total,'snapshot',cutoff);
end;$$;

-- Duplicate warnings for the dashboard. registration_number and form_four_index
-- groups are defensive: the unique constraints mean they can never return a
-- group today, and they keep the warning honest if a constraint is ever
-- amended. The realistic case is the same full name submitted twice under two
-- different registration numbers (a retyped number), which no constraint blocks.
create or replace function public.heslb_pending_disbursement_duplicates()returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
 if not public.can_manage_heslb_pending_disbursement()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 with groups as(
  select 'full_name'as field,full_name as value,count(*)as n,jsonb_agg(reference order by created_at)as refs from public.heslb_pending_disbursement_submissions group by full_name having count(*)>1
  union all
  select 'registration_number',registration_number,count(*),jsonb_agg(reference order by created_at) from public.heslb_pending_disbursement_submissions group by registration_number having count(*)>1
  union all
  select 'form_four_index',form_four_index,count(*),jsonb_agg(reference order by created_at) from public.heslb_pending_disbursement_submissions group by form_four_index having count(*)>1
 )
 select coalesce(jsonb_agg(to_jsonb(g)order by g.n desc,g.value),'[]'::jsonb)into data from groups g;
 return data;
end;$$;

-- ---------------------------------------------------------------------
-- 5. Open/close: super_admin only, audited, deletes nothing
-- ---------------------------------------------------------------------
create or replace function public.configure_heslb_pending_disbursement(p_open boolean)returns void
language plpgsql security definer set search_path='' as $$begin
 if not public.can_manage_heslb_pending_disbursement()or not exists(select 1 from public.profiles where id=auth.uid()and role='super_admin')then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_open is null then raise exception 'INVALID_REQUEST';end if;
 update public.heslb_pending_disbursement_settings set is_open=p_open where id=1;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'heslb_pending_disbursement.intake','is_open='||p_open::text);
end;$$;

-- ---------------------------------------------------------------------
-- 6. Grants. The public gets exactly two functions: the open/closed flag and
--    the validated submit. The list, the gate, the duplicates and the
--    configure switch go to authenticated only, and each RPC re-checks the
--    gate server-side regardless of the grant.
-- ---------------------------------------------------------------------
revoke all on function public.can_manage_heslb_pending_disbursement(),public.heslb_pending_disbursement_info(),public.submit_heslb_pending_disbursement(jsonb,uuid),public.list_heslb_pending_disbursement(text,timestamptz,uuid,timestamptz),public.configure_heslb_pending_disbursement(boolean),public.heslb_pending_disbursement_duplicates()from public,anon,authenticated;
grant execute on function public.heslb_pending_disbursement_info(),public.submit_heslb_pending_disbursement(jsonb,uuid)to anon,authenticated;
grant execute on function public.can_manage_heslb_pending_disbursement(),public.list_heslb_pending_disbursement(text,timestamptz,uuid,timestamptz),public.configure_heslb_pending_disbursement(boolean),public.heslb_pending_disbursement_duplicates()to authenticated;

-- ---------------------------------------------------------------------
-- 7. log_data_access(): re-created with the migration 038 body unchanged,
--    plus one new dataset case for this module's exports. The dataset
--    allow-list is inside the function, so extending it means replacing the
--    function — the 038 file itself is never edited. Nothing existing is
--    widened: every other branch restates the same gate it did in 038, and
--    this module's branch resolves to the same is_heslb_manager() check that
--    guards its own list RPC. See 038's header for the return contract.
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

  if (p_operation = 'export' and p_outcome in ('attempted', 'committed'))
     or (p_operation = 'import' and p_outcome in ('prepared', 'download_initiated')) then
    raise exception 'INVALID_STAGE' using errcode = '22023';
  end if;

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
      when 'heslb_pending_disbursement' then public.is_heslb_manager()
      else false
    end;
  end if;

  if v_actor is null or v_authorized is distinct from true then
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

notify pgrst,'reload schema';
commit;
