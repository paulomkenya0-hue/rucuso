-- Self-reported loan challenges: one student, multiple independent groups.
-- Reuses the Loans ministry routing/minister + deputy + super-admin permissions.
begin;
create table if not exists public.loan_challenge_settings(
 id smallint primary key default 1 check(id=1),is_open boolean not null default true
);
insert into public.loan_challenge_settings(id)values(1)on conflict do nothing;
create table if not exists public.loan_challenges(
 id uuid primary key default gen_random_uuid(),
 reference text not null unique default('HLC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 tracking_token uuid not null unique default gen_random_uuid(),
 full_name text not null check(char_length(full_name)between 5 and 150 and full_name~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'),
 registration_number text not null unique check(registration_number~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'),
 index_number text not null unique check(index_number~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'),
 phone text not null check(phone~'^0[67][0-9]{8}$'),
 missing_sims_allocation boolean not null,
 missing_tuition_disbursement boolean not null,
 missing_boom_disbursement boolean not null,
 beneficiary_confirmed boolean not null check(beneficiary_confirmed),
 consent boolean not null check(consent),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create index if not exists loan_challenges_order on public.loan_challenges(created_at desc,id desc);
alter table public.loan_challenge_settings enable row level security;
alter table public.loan_challenges enable row level security;
revoke all on public.loan_challenge_settings,public.loan_challenges from public,anon,authenticated;
create or replace function public.can_manage_loan_challenges()returns boolean
language sql stable security definer set search_path='' as $$select public.can_manage_loan_pending();$$;
create or replace function public.loan_challenges_info()returns jsonb
language sql stable security definer set search_path='' as $$select jsonb_build_object('is_open',is_open)from public.loan_challenge_settings where id=1;$$;
create or replace function public.save_loan_challenge(p_payload jsonb,p_reference text default null,p_token uuid default null)returns jsonb
language plpgsql security definer set search_path='' as $$
declare n text;r text;i text;p text;s boolean;t boolean;b boolean;resolved boolean;v public.loan_challenges;v_open boolean;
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
 resolved:=coalesce(p_payload->'all_resolved'='true'::jsonb,false);
 if resolved then s:=false;t:=false;b:=false;end if;
 if not(s or t or b)and(p_reference is null or not resolved)then raise exception 'SELECT_GROUP';end if;
 select is_open into v_open from public.loan_challenge_settings where id=1 for update;
 if v_open is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if p_reference is not null then
  select *into v from public.loan_challenges where reference=upper(btrim(p_reference))and tracking_token=p_token for update;
  if not found then raise exception 'INVALID_RECEIPT';end if;
  if v.registration_number<>r or v.index_number<>i then raise exception 'IDENTITY_IMMUTABLE';end if;
  update public.loan_challenges set full_name=n,phone=p,missing_sims_allocation=s,missing_tuition_disbursement=t,missing_boom_disbursement=b,updated_at=clock_timestamp()where id=v.id returning *into v;
 else
  if exists(select 1 from public.loan_challenges where registration_number=r or index_number=i)then raise exception 'USE_EXISTING_RECEIPT';end if;
  if(select count(*)from public.loan_challenges where created_at>=date_trunc('day',now()at time zone 'Africa/Dar_es_Salaam')at time zone 'Africa/Dar_es_Salaam')>=1000 then raise exception 'DAILY_LIMIT';end if;
  insert into public.loan_challenges(full_name,registration_number,index_number,phone,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,beneficiary_confirmed,consent)
  values(n,r,i,p,s,t,b,true,true)returning *into v;
 end if;
 return jsonb_build_object('reference',v.reference,'tracking_token',v.tracking_token);
end;$$;
create or replace function public.read_loan_challenge(p_reference text,p_token uuid)returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(c)-'tracking_token'-'id'-'beneficiary_confirmed'-'consent'from public.loan_challenges c where reference=upper(btrim(p_reference))and tracking_token=p_token;
$$;
create or replace function public.list_loan_challenges(p_group text default 'all',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;total bigint;cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_group is null or p_group not in('all','sims','tuition','boom')or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_FILTER';end if;
 select count(*)into total from public.loan_challenges where created_at<=cutoff and(case p_group when 'sims'then missing_sims_allocation when 'tuition'then missing_tuition_disbursement when 'boom'then missing_boom_disbursement else true end);
 select coalesce(jsonb_agg(to_jsonb(q)order by q.created_at desc,q.id desc),'[]')into result from(
 select id,reference,full_name,registration_number,index_number,phone,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,created_at,updated_at
 from public.loan_challenges where created_at<=cutoff and(case p_group when 'sims'then missing_sims_allocation when 'tuition'then missing_tuition_disbursement when 'boom'then missing_boom_disbursement else true end)
 and(p_before is null or(created_at,id)<(p_before,p_before_id))order by created_at desc,id desc limit 200)q;
 return jsonb_build_object('rows',result,'total',total,'snapshot',cutoff);
end;$$;
create or replace function public.loan_challenge_totals()returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 return(select jsonb_build_object('all',count(*),'sims',count(*)filter(where missing_sims_allocation),'tuition',count(*)filter(where missing_tuition_disbursement),'boom',count(*)filter(where missing_boom_disbursement))from public.loan_challenges);
end;$$;
create or replace function public.configure_loan_challenges(p_open boolean)returns void
language plpgsql security definer set search_path='' as $$begin
 if not public.is_super_admin()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_open is null then raise exception 'INVALID_SETTINGS';end if;
 update public.loan_challenge_settings set is_open=p_open where id=1;
end;$$;
revoke all on function public.can_manage_loan_challenges(),public.loan_challenges_info(),public.save_loan_challenge(jsonb,text,uuid),public.read_loan_challenge(text,uuid),public.list_loan_challenges(text,timestamptz,uuid,timestamptz),public.loan_challenge_totals(),public.configure_loan_challenges(boolean)from public,anon,authenticated;
grant execute on function public.loan_challenges_info(),public.save_loan_challenge(jsonb,text,uuid),public.read_loan_challenge(text,uuid)to anon,authenticated;
grant execute on function public.can_manage_loan_challenges(),public.list_loan_challenges(text,timestamptz,uuid,timestamptz),public.loan_challenge_totals(),public.configure_loan_challenges(boolean)to authenticated;

create or replace function public.staff_portal_overview()returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cards jsonb:='[]'::jsonb;n bigint;total bigint;
begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid()and p.active and not coalesce(p.must_change_password,false)and(p.role='super_admin'or(p.role='leader'and p.position in('minister','deputy_minister'))))then return cards;end if;
 select count(*),count(*)filter(where status='New')into total,n from public.feedback where public.can_access_ministry(ministry_id);
 cards:=cards||jsonb_build_array(jsonb_build_object('key','feedback','label','Maoni na malalamiko ya wizara','href','/leader/inbox/','total',total,'new',n));
 if public.can_manage_education()then
 select count(*),count(*)filter(where status='submitted')into total,n from public.education_feedback;
 cards:=cards||jsonb_build_array(jsonb_build_object('key','education','label','Maoni ya Elimu','href','/admin/education/','total',total,'new',n));end if;
 if public.can_manage_security_cases()then
 select count(*),count(*)filter(where status='submitted')into total,n from public.student_cases where kind in('lost','found')and public.can_access_ministry(ministry_id);
 cards:=cards||jsonb_build_array(jsonb_build_object('key','security','label','Ripoti za Ulinzi: vilivyopotea / kuokotwa','href','/staff/student-services/','total',total,'new',n));end if;
 if public.can_manage_sports()then
 select count(*)into total from public.sports_registrations;
 cards:=cards||jsonb_build_array(jsonb_build_object('key','sports','label','Waliojisajili Michezo','href','/admin/sports/','total',total));end if;
 if public.can_manage_loan_pending()then
 select count(*)into total from public.loan_pending_samples;
 cards:=cards||jsonb_build_array(jsonb_build_object('key','loans','label','Sample za Mkopo Pending','href','/admin/loan-pending/','total',total));end if;
 select count(*),count(*)filter(where status='submitted')into total,n from public.student_cases where kind='first_year_feedback'and public.can_access_ministry(ministry_id);
 cards:=cards||jsonb_build_array(jsonb_build_object('key','first_year','label','Maoni ya mwaka wa kwanza','href','/staff/student-services/','total',total,'new',n));
 if public.can_manage_loan_challenges()then
 select count(*)into total from public.loan_challenges;
 cards:=cards||jsonb_build_array(jsonb_build_object('key','loan_challenges','label','Changamoto za mkopo: SIMS, Ada, BOOM','href','/admin/loan-challenges/','total',total));end if;
 return cards;
end;$$;
notify pgrst,'reload schema';
commit;
