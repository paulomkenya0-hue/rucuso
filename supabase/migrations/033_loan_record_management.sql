-- Private record reopening by reference + original phone, and audited staff deletion.
-- Apply after 032. Phone matching is a knowledge check, not an SMS/OTP check.
begin;
create table if not exists public.loan_edit_attempts(
 reference_hash text primary key check(reference_hash~'^[0-9a-f]{64}$'),
 window_started_at timestamptz not null, attempts smallint not null check(attempts between 1 and 11)
);
create index if not exists loan_edit_attempts_window on public.loan_edit_attempts(window_started_at);
alter table public.loan_edit_attempts enable row level security;
revoke all on public.loan_edit_attempts from public,anon,authenticated;
create or replace function public.open_loan_challenge(p_reference text,p_phone text)returns jsonb
language plpgsql security definer set search_path='' as $$
declare ref text:=upper(btrim(p_reference));v_phone text:=regexp_replace(p_phone,'[[:space:]]','','g');key text;n smallint;v public.loan_challenges;
begin
 if ref is null or length(ref)>64 or ref!~'^(HLC-[A-Z0-9]{1,40}|RUCU-[0-9]{4}-[0-9]{2}-[0-9]{2}-[A-Z0-9]{1,32})$'then
  return jsonb_build_object('error','INVALID_REFERENCE_OR_PHONE');
 end if;
 key:=encode(sha256(convert_to(ref,'UTF8')),'hex');
 -- One lock bounds new reference buckets as well as concurrent guesses.
 perform pg_advisory_xact_lock(330033);
 delete from public.loan_edit_attempts where window_started_at<clock_timestamp()-interval '1 day';
 if not exists(select 1 from public.loan_edit_attempts where reference_hash=key)and(select count(*)from public.loan_edit_attempts)>=20000 then
  return jsonb_build_object('error','SLOW_DOWN');
 end if;
 insert into public.loan_edit_attempts(reference_hash,window_started_at,attempts)values(key,clock_timestamp(),1)
 on conflict(reference_hash)do update set
 attempts=case when public.loan_edit_attempts.window_started_at<clock_timestamp()-interval '15 minutes'then 1 else least(public.loan_edit_attempts.attempts+1,11)end,
 window_started_at=case when public.loan_edit_attempts.window_started_at<clock_timestamp()-interval '15 minutes'then clock_timestamp()else public.loan_edit_attempts.window_started_at end
 returning attempts into n;
 -- Errors are returned instead of raised so failed attempts remain committed.
 if n>10 then return jsonb_build_object('error','SLOW_DOWN');end if;
 if v_phone is null or v_phone!~'^0[67][0-9]{8}$'then return jsonb_build_object('error','INVALID_REFERENCE_OR_PHONE');end if;
 select *into v from public.loan_challenges where reference=ref and public.loan_challenges.phone=v_phone;
 if not found then return jsonb_build_object('error','INVALID_REFERENCE_OR_PHONE');end if;
 return jsonb_build_object('record',to_jsonb(v)-'tracking_token'-'id'-'beneficiary_confirmed'-'consent','tracking_token',v.tracking_token);
end;$$;
revoke all on function public.open_loan_challenge(text,text)from public,anon,authenticated;
grant execute on function public.open_loan_challenge(text,text)to anon,authenticated;

create or replace function public.delete_loan_challenge(p_id uuid,p_reference text)returns void
language plpgsql security definer set search_path='' as $$
declare v public.loan_challenges;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 select *into v from public.loan_challenges where id=p_id and reference=p_reference for update;
 if not found then raise exception 'RECORD_NOT_FOUND';end if;
 insert into public.audit_logs(actor_id,actor_label,action,details)
 select auth.uid(),p.full_name,'loan_challenge_deleted','id='||v.id::text||'; reference='||v.reference from public.profiles p where p.id=auth.uid();
 if not found then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 delete from public.loan_challenges where id=v.id;
end;$$;
revoke all on function public.delete_loan_challenge(uuid,text)from public,anon,authenticated;
grant execute on function public.delete_loan_challenge(uuid,text)to authenticated;

create or replace function public.save_loan_challenge(p_payload jsonb,p_reference text default null,p_token uuid default null)returns jsonb
language plpgsql security definer set search_path='' as $$
declare n text;r text;i text;p text;s boolean;t boolean;b boolean;resolved boolean;x boolean;c boolean;g text;v public.loan_challenges;v_open boolean;
begin
 n:=regexp_replace(btrim(p_payload->>'full_name'),'[[:space:]]+',' ','g');
 r:=upper(regexp_replace(p_payload->>'registration_number','[[:space:]]','','g'));
 i:=upper(regexp_replace(p_payload->>'index_number','[[:space:]]','','g'));
 p:=regexp_replace(p_payload->>'phone','[[:space:]]','','g');
 if n is null or char_length(n)not between 5 and 150 or n!~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'then raise exception 'INVALID_NAME';end if;
 if r is null or r!~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'then raise exception 'INVALID_REG';end if;
 if i is null or i!~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'then raise exception 'INVALID_INDEX';end if;
 if p is null or p!~'^0[67][0-9]{8}$'then raise exception 'INVALID_PHONE';end if;
 if jsonb_typeof(p_payload->'missing_sims_allocation')is distinct from 'boolean'or jsonb_typeof(p_payload->'missing_tuition_disbursement')is distinct from 'boolean'or jsonb_typeof(p_payload->'missing_boom_disbursement')is distinct from 'boolean'then raise exception 'INVALID_GROUPS';end if;
 s:=(p_payload->>'missing_sims_allocation')::boolean;t:=(p_payload->>'missing_tuition_disbursement')::boolean;b:=(p_payload->>'missing_boom_disbursement')::boolean;
 if p_payload->'beneficiary_confirmed'is distinct from 'true'::jsonb or p_payload->'consent'is distinct from 'true'::jsonb then raise exception 'CONSENT_REQUIRED';end if;
 if p_payload ? 'missing_transfer' and jsonb_typeof(p_payload->'missing_transfer')is distinct from 'boolean' then raise exception 'INVALID_GROUPS';end if;
 if p_payload ? 'missing_continuing_allocation' and jsonb_typeof(p_payload->'missing_continuing_allocation')is distinct from 'boolean'then raise exception 'INVALID_GROUPS';end if;
 c:=coalesce((p_payload->>'missing_continuing_allocation')::boolean,false);
 x:=coalesce((p_payload->>'missing_transfer')::boolean,false);g:=nullif(upper(btrim(p_payload->>'gender')),'');
 if g is not null and g not in('M','F')then raise exception 'INVALID_GENDER';end if;
 resolved:=coalesce(p_payload->'all_resolved'='true'::jsonb,false);
 if resolved then s:=false;t:=false;b:=false;x:=false;c:=false;end if;
 if not(s or t or b or x or c)and(p_reference is null or not resolved)then raise exception 'SELECT_GROUP';end if;
 select is_open into v_open from public.loan_challenge_settings where id=1 for update;
 if v_open is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if p_reference is not null then
  select *into v from public.loan_challenges where reference=upper(btrim(p_reference))and tracking_token=p_token for update;
  if not found then raise exception 'INVALID_RECEIPT';end if;
  if not(p_payload ? 'missing_continuing_allocation')and not resolved then c:=v.missing_continuing_allocation;end if;
  if not(p_payload ? 'missing_transfer')and not resolved then x:=v.missing_transfer;end if;g:=coalesce(g,v.gender);
  if(x or c)and g is null then raise exception 'INVALID_GENDER';end if;
  if exists(select 1 from public.loan_challenges c where c.id<>v.id and(c.registration_number=r or c.index_number=i))then raise exception 'USE_EXISTING_RECEIPT';end if;
  update public.loan_challenges set full_name=n,registration_number=r,index_number=i,phone=p,tracking_token=gen_random_uuid(),gender=g,missing_transfer=x,missing_continuing_allocation=c,missing_sims_allocation=s,missing_tuition_disbursement=t,missing_boom_disbursement=b,updated_at=clock_timestamp()where id=v.id returning *into v;
 else
  if(x or c)and g is null then raise exception 'INVALID_GENDER';end if;
  if exists(select 1 from public.loan_challenges where registration_number=r or index_number=i)then raise exception 'USE_EXISTING_RECEIPT';end if;
  if(select count(*)from public.loan_challenges where created_at>=date_trunc('day',now()at time zone 'Africa/Dar_es_Salaam')at time zone 'Africa/Dar_es_Salaam')>=1000 then raise exception 'DAILY_LIMIT';end if;
  insert into public.loan_challenges(full_name,registration_number,index_number,phone,gender,missing_transfer,missing_continuing_allocation,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,beneficiary_confirmed,consent)
  values(n,r,i,p,g,x,c,s,t,b,true,true)returning *into v;
 end if;
 return jsonb_build_object('reference',v.reference,'tracking_token',v.tracking_token);
end;$$;

notify pgrst,'reload schema';
commit;
