-- Apply after 029. Includes dated references from 030.
begin;
alter table public.loan_challenges add column if not exists missing_continuing_allocation boolean not null default false;
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.loan_challenges'::regclass and conname='loan_challenges_continuing_gender')then
 alter table public.loan_challenges add constraint loan_challenges_continuing_gender check(not missing_continuing_allocation or gender is not null);
 end if;
end;$$;
alter table public.loan_challenges alter column reference set default ('RUCU-'||to_char(clock_timestamp()at time zone 'Africa/Dar_es_Salaam','YYYY-MM-DD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)));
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
  if v.registration_number<>r or v.index_number<>i then raise exception 'IDENTITY_IMMUTABLE';end if;
  update public.loan_challenges set full_name=n,phone=p,gender=g,missing_transfer=x,missing_continuing_allocation=c,missing_sims_allocation=s,missing_tuition_disbursement=t,missing_boom_disbursement=b,updated_at=clock_timestamp()where id=v.id returning *into v;
 else
  if(x or c)and g is null then raise exception 'INVALID_GENDER';end if;
  if exists(select 1 from public.loan_challenges where registration_number=r or index_number=i)then raise exception 'USE_EXISTING_RECEIPT';end if;
  if(select count(*)from public.loan_challenges where created_at>=date_trunc('day',now()at time zone 'Africa/Dar_es_Salaam')at time zone 'Africa/Dar_es_Salaam')>=1000 then raise exception 'DAILY_LIMIT';end if;
  insert into public.loan_challenges(full_name,registration_number,index_number,phone,gender,missing_transfer,missing_continuing_allocation,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,beneficiary_confirmed,consent)
  values(n,r,i,p,g,x,c,s,t,b,true,true)returning *into v;
 end if;
 return jsonb_build_object('reference',v.reference,'tracking_token',v.tracking_token);
end;$$;
create or replace function public.list_loan_challenges(p_group text default 'all',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;total bigint;cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_group is null or p_group not in('all','sims','tuition','boom','transfer','continuing')or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_FILTER';end if;
 select count(*)into total from public.loan_challenges where created_at<=cutoff and(case p_group when 'sims'then missing_sims_allocation when 'tuition'then missing_tuition_disbursement when 'continuing'then missing_continuing_allocation when 'transfer'then missing_transfer when 'boom'then missing_boom_disbursement else true end);
 select coalesce(jsonb_agg(to_jsonb(q)order by q.created_at desc,q.id desc),'[]')into result from(
 select id,reference,full_name,registration_number,index_number,phone,gender,missing_transfer,missing_continuing_allocation,missing_sims_allocation,missing_tuition_disbursement,missing_boom_disbursement,created_at,updated_at
 from public.loan_challenges where created_at<=cutoff and(case p_group when 'sims'then missing_sims_allocation when 'tuition'then missing_tuition_disbursement when 'continuing'then missing_continuing_allocation when 'transfer'then missing_transfer when 'boom'then missing_boom_disbursement else true end)
 and(p_before is null or(created_at,id)<(p_before,p_before_id))order by created_at desc,id desc limit 200)q;
 return jsonb_build_object('rows',result,'total',total,'snapshot',cutoff);
end;$$;
create or replace function public.loan_challenge_totals()returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 return(select jsonb_build_object('continuing',count(*)filter(where missing_continuing_allocation),'transfer',count(*)filter(where missing_transfer),'all',count(*),'sims',count(*)filter(where missing_sims_allocation),'tuition',count(*)filter(where missing_tuition_disbursement),'boom',count(*)filter(where missing_boom_disbursement))from public.loan_challenges);
end;$$;


notify pgrst,'reload schema';
commit;
