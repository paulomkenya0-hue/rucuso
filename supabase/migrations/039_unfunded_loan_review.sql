-- Unfunded HESLB applicants: death certificate attached and/or TASAF declared.
-- Evidence is sent manually to the minister on WhatsApp; no uploads or automatic verification.
begin;
create table if not exists public.unfunded_loan_settings(id smallint primary key check(id=1),is_open boolean not null default true);
insert into public.unfunded_loan_settings(id)values(1)on conflict do nothing;
create table if not exists public.unfunded_loan_applications(
 id uuid primary key default gen_random_uuid(),submission_key uuid not null unique,
 reference text not null unique check(reference~'^[A-Z0-9]{10}$'),
 academic_year text not null default '2026/2027' check(academic_year='2026/2027'),
 full_name text not null check(char_length(full_name)between 5 and 150 and full_name~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'),
 registration_number text not null unique check(registration_number~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'),
 index_number text not null unique check(index_number~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'),
 gender text not null check(gender in('M','F')),phone text not null check(phone~'^0[67][0-9]{8}$'),
 applied_unfunded boolean not null check(applied_unfunded),consent boolean not null check(consent),
 death_certificate_attached boolean not null,tasaf_declared boolean not null,check(death_certificate_attached or tasaf_declared),
 verification_status text not null default 'pending' check(verification_status in('pending','verified','needs_review')),verified_by uuid,verified_at timestamptz,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists unfunded_loans_order on public.unfunded_loan_applications(created_at desc,id desc);
alter table public.unfunded_loan_settings enable row level security;
alter table public.unfunded_loan_applications enable row level security;
revoke all on public.unfunded_loan_settings,public.unfunded_loan_applications from public,anon,authenticated;
create or replace function public.can_manage_unfunded_loans()returns boolean
language sql stable security definer set search_path='' as $$
select public.can_manage_tuition_signing();$$;
create or replace function public.unfunded_loans_info()returns jsonb
language sql stable security definer set search_path='' as $$select jsonb_build_object('is_open',is_open,'academic_year','2026/2027')from public.unfunded_loan_settings where id=1;$$;
create or replace function public.submit_unfunded_loan(p_payload jsonb,p_key uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare n text;r text;i text;g text;p text;v public.unfunded_loan_applications;opened boolean;ref text;dc boolean;tf boolean;
begin
 n:=regexp_replace(btrim(p_payload->>'full_name'),'[[:space:]]+',' ','g');r:=upper(regexp_replace(p_payload->>'registration_number','[[:space:]]','','g'));i:=upper(regexp_replace(p_payload->>'index_number','[[:space:]]','','g'));g:=upper(btrim(p_payload->>'gender'));p:=regexp_replace(p_payload->>'phone','[[:space:]]','','g');
 if p_key is null then raise exception 'INVALID_REQUEST';end if;
 if n is null or char_length(n)not between 5 and 150 or n!~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'then raise exception 'INVALID_NAME';end if;
 if r is null or r!~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'then raise exception 'INVALID_REG';end if;
 if i is null or i!~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'then raise exception 'INVALID_INDEX';end if;
 if g is null or g not in('M','F')then raise exception 'INVALID_GENDER';end if;
 if p is null or p!~'^0[67][0-9]{8}$'then raise exception 'INVALID_PHONE';end if;
 if p_payload->'applied_unfunded'is distinct from 'true'::jsonb or p_payload->'consent'is distinct from 'true'::jsonb then raise exception 'CONSENT_REQUIRED';end if;
 if jsonb_typeof(p_payload->'death_certificate_attached')is distinct from 'boolean'or jsonb_typeof(p_payload->'tasaf_declared')is distinct from 'boolean'then raise exception 'INVALID_GROUP';end if;
 dc:=(p_payload->>'death_certificate_attached')::boolean;tf:=(p_payload->>'tasaf_declared')::boolean;if not(dc or tf)then raise exception 'INVALID_GROUP';end if;
 -- Serialize creation/retries and intake closure; no raw table client access.
 select is_open into opened from public.unfunded_loan_settings where id=1 for update;
 select *into v from public.unfunded_loan_applications where submission_key=p_key;
 if found then
  if v.full_name<>n or v.registration_number<>r or v.index_number<>i or v.gender<>g or v.phone<>p or v.death_certificate_attached<>dc or v.tasaf_declared<>tf then raise exception 'REQUEST_CHANGED';end if;
  return jsonb_build_object('reference',v.reference,'already_saved',true);
 end if;
 if opened is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if exists(select 1 from public.unfunded_loan_applications where registration_number=r or index_number=i)then raise exception 'DUPLICATE_STUDENT';end if;
 loop
 ref:='RU'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));exit when not exists(select 1 from public.unfunded_loan_applications where reference=ref);end loop;
 insert into public.unfunded_loan_applications(submission_key,reference,full_name,registration_number,index_number,gender,phone,applied_unfunded,consent,death_certificate_attached,tasaf_declared)values(p_key,ref,n,r,i,g,p,true,true,dc,tf)returning *into v;
 return jsonb_build_object('reference',v.reference,'already_saved',false);
exception when unique_violation then raise exception 'DUPLICATE_STUDENT';
end;$$;
create or replace function public.list_unfunded_loans(p_search text default '',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null,p_group text default 'all',p_export boolean default false)returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());q text:=lower(btrim(coalesce(p_search,'')));data jsonb;total bigint;
begin
 if not public.can_manage_unfunded_loans()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_group is null or p_group not in('all','death','tasaf')or p_export is null then raise exception 'INVALID_GROUP';end if;
 if char_length(q)>100 or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_SEARCH';end if;
 select count(*)into total from public.unfunded_loan_applications c where c.created_at<=cutoff and(p_group='all'or(p_group='death'and c.death_certificate_attached)or(p_group='tasaf'and c.tasaf_declared))and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.index_number,c.phone,c.reference)),t)=0);
 select coalesce(jsonb_agg(to_jsonb(x)-'submission_key'-'consent'-'applied_unfunded'-'verified_by'order by x.created_at desc,x.id desc),'[]'::jsonb)into data from(select c.*from public.unfunded_loan_applications c where c.created_at<=cutoff and(p_group='all'or(p_group='death'and c.death_certificate_attached)or(p_group='tasaf'and c.tasaf_declared))and(p_before is null or(c.created_at,c.id)<(p_before,p_before_id))and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.index_number,c.phone,c.reference)),t)=0)order by c.created_at desc,c.id desc limit 200)x;
 if p_export then insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'unfunded_loans.export.page','rows='||jsonb_array_length(data)||'; group='||p_group);end if;
 return jsonb_build_object('rows',data,'total',total,'snapshot',cutoff);
end;$$;
create or replace function public.configure_unfunded_loans(p_open boolean)returns void
language plpgsql security definer set search_path='' as $$begin
 if not public.can_manage_unfunded_loans()or not exists(select 1 from public.profiles where id=auth.uid()and role='super_admin')then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_open is null then raise exception 'INVALID_REQUEST';end if;
 update public.unfunded_loan_settings set is_open=p_open where id=1;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'unfunded_loans.intake','is_open='||p_open::text);
end;$$;
create or replace function public.delete_unfunded_loan(p_id uuid,p_reference text)returns void
language plpgsql security definer set search_path='' as $$declare v public.unfunded_loan_applications;begin
 if not public.can_manage_unfunded_loans()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 delete from public.unfunded_loan_applications where id=p_id and reference=p_reference returning *into v;
 if not found then raise exception 'RECORD_NOT_FOUND';end if;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'unfunded_loans.deleted','id='||v.id||'; reference='||v.reference);
end;$$;
revoke all on function public.can_manage_unfunded_loans(),public.unfunded_loans_info(),public.submit_unfunded_loan(jsonb,uuid),public.list_unfunded_loans(text,timestamptz,uuid,timestamptz,text,boolean),public.configure_unfunded_loans(boolean),public.delete_unfunded_loan(uuid,text)from public,anon,authenticated;
grant execute on function public.unfunded_loans_info(),public.submit_unfunded_loan(jsonb,uuid)to anon,authenticated;
grant execute on function public.can_manage_unfunded_loans(),public.list_unfunded_loans(text,timestamptz,uuid,timestamptz,text,boolean),public.configure_unfunded_loans(boolean),public.delete_unfunded_loan(uuid,text)to authenticated;
create or replace function public.verify_unfunded_loan(p_id uuid,p_status text)returns void
language plpgsql security definer set search_path='' as $$begin
 if not public.can_manage_unfunded_loans()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_status is null or p_status not in('pending','verified','needs_review')then raise exception 'INVALID_STATUS';end if;
 update public.unfunded_loan_applications set verification_status=p_status,verified_by=auth.uid(),verified_at=clock_timestamp()where id=p_id;
 if not found then raise exception 'RECORD_NOT_FOUND';end if;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'unfunded_loans.verification','id='||p_id||'; status='||p_status);
end;$$;
revoke all on function public.verify_unfunded_loan(uuid,text)from public,anon,authenticated;
grant execute on function public.verify_unfunded_loan(uuid,text)to authenticated;
notify pgrst,'reload schema';
commit;
