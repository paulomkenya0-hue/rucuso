-- Separate opt-in contact register for tuition-signing reminders. Self-reported.
begin;
create table if not exists public.tuition_signing_settings(id smallint primary key check(id=1),is_open boolean not null default true);
insert into public.tuition_signing_settings(id)values(1)on conflict do nothing;
create table if not exists public.tuition_signing_contacts(
 id uuid primary key default gen_random_uuid(),submission_key uuid not null unique,
 reference text not null unique default('ADA-2026-27-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 academic_year text not null default '2026/2027' check(academic_year='2026/2027'),
 full_name text not null check(char_length(full_name)between 5 and 150 and full_name~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'),
 registration_number text not null unique check(registration_number~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'),
 index_number text not null unique check(index_number~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'),
 gender text not null check(gender in('M','F')),phone text not null check(phone~'^0[67][0-9]{8}$'),
 tuition_confirmed boolean not null check(tuition_confirmed),sms_consent boolean not null check(sms_consent),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists tuition_signing_order on public.tuition_signing_contacts(created_at desc,id desc);
alter table public.tuition_signing_settings enable row level security;
alter table public.tuition_signing_contacts enable row level security;
revoke all on public.tuition_signing_settings,public.tuition_signing_contacts from public,anon,authenticated;
create or replace function public.can_manage_tuition_signing()returns boolean
language sql stable security definer set search_path='' as $$
select public.can_manage_loan_pending()and exists(select 1 from public.profiles p where p.id=auth.uid()and p.active and not coalesce(p.must_change_password,false)and(p.role='super_admin'or(p.role='leader'and p.position in('minister','deputy_minister'))));$$;
create or replace function public.tuition_signing_info()returns jsonb
language sql stable security definer set search_path='' as $$select jsonb_build_object('is_open',is_open,'academic_year','2026/2027')from public.tuition_signing_settings where id=1;$$;
create or replace function public.submit_tuition_signing(p_payload jsonb,p_key uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare n text;r text;i text;g text;p text;v public.tuition_signing_contacts;opened boolean;
begin
 n:=regexp_replace(btrim(p_payload->>'full_name'),'[[:space:]]+',' ','g');r:=upper(regexp_replace(p_payload->>'registration_number','[[:space:]]','','g'));i:=upper(regexp_replace(p_payload->>'index_number','[[:space:]]','','g'));g:=upper(btrim(p_payload->>'gender'));p:=regexp_replace(p_payload->>'phone','[[:space:]]','','g');
 if p_key is null then raise exception 'INVALID_REQUEST';end if;
 if n is null or char_length(n)not between 5 and 150 or n!~'^[^[:space:]]+ [^[:space:]]+ [^[:space:]].*$'then raise exception 'INVALID_NAME';end if;
 if r is null or r!~'^RU/[A-Z0-9-]+/[0-9]{4}/[0-9]{1,8}$'then raise exception 'INVALID_REG';end if;
 if i is null or i!~'^[SP][0-9]{4}\.[0-9]{4}\.[0-9]{4}$'then raise exception 'INVALID_INDEX';end if;
 if g is null or g not in('M','F')then raise exception 'INVALID_GENDER';end if;
 if p is null or p!~'^0[67][0-9]{8}$'then raise exception 'INVALID_PHONE';end if;
 if p_payload->'tuition_confirmed'is distinct from 'true'::jsonb or p_payload->'sms_consent'is distinct from 'true'::jsonb then raise exception 'CONSENT_REQUIRED';end if;
 -- Serialize creation/retries and intake closure; no raw table client access.
 select is_open into opened from public.tuition_signing_settings where id=1 for update;
 select *into v from public.tuition_signing_contacts where submission_key=p_key;
 if found then
  if v.full_name<>n or v.registration_number<>r or v.index_number<>i or v.gender<>g or v.phone<>p then raise exception 'REQUEST_CHANGED';end if;
  return jsonb_build_object('reference',v.reference,'already_saved',true);
 end if;
 if opened is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if exists(select 1 from public.tuition_signing_contacts where registration_number=r or index_number=i)then raise exception 'DUPLICATE_STUDENT';end if;
 insert into public.tuition_signing_contacts(submission_key,full_name,registration_number,index_number,gender,phone,tuition_confirmed,sms_consent)values(p_key,n,r,i,g,p,true,true)returning *into v;
 return jsonb_build_object('reference',v.reference,'already_saved',false);
exception when unique_violation then raise exception 'DUPLICATE_STUDENT';
end;$$;
create or replace function public.list_tuition_signing(p_search text default '',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());q text:=lower(btrim(coalesce(p_search,'')));data jsonb;total bigint;
begin
 if not public.can_manage_tuition_signing()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if char_length(q)>100 or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_SEARCH';end if;
 select count(*)into total from public.tuition_signing_contacts c where c.created_at<=cutoff and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.index_number,c.phone,c.reference)),t)=0);
 select coalesce(jsonb_agg(to_jsonb(x)-'submission_key'-'sms_consent'-'tuition_confirmed'order by x.created_at desc,x.id desc),'[]'::jsonb)into data from(select c.*from public.tuition_signing_contacts c where c.created_at<=cutoff and(p_before is null or(c.created_at,c.id)<(p_before,p_before_id))and not exists(select 1 from regexp_split_to_table(q,'[[:space:]]+')t where t<>''and strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.index_number,c.phone,c.reference)),t)=0)order by c.created_at desc,c.id desc limit 200)x;
 return jsonb_build_object('rows',data,'total',total,'snapshot',cutoff);
end;$$;
create or replace function public.configure_tuition_signing(p_open boolean)returns void
language plpgsql security definer set search_path='' as $$begin
 if not public.can_manage_tuition_signing()or not exists(select 1 from public.profiles where id=auth.uid()and role='super_admin')then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_open is null then raise exception 'INVALID_REQUEST';end if;
 update public.tuition_signing_settings set is_open=p_open where id=1;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'tuition_signing.intake','is_open='||p_open::text);
end;$$;
create or replace function public.delete_tuition_signing(p_id uuid,p_reference text)returns void
language plpgsql security definer set search_path='' as $$declare v public.tuition_signing_contacts;begin
 if not public.can_manage_tuition_signing()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 delete from public.tuition_signing_contacts where id=p_id and reference=p_reference returning *into v;
 if not found then raise exception 'RECORD_NOT_FOUND';end if;
 insert into public.audit_logs(actor_id,action,details)values(auth.uid(),'tuition_signing.deleted','id='||v.id||'; reference='||v.reference);
end;$$;
revoke all on function public.can_manage_tuition_signing(),public.tuition_signing_info(),public.submit_tuition_signing(jsonb,uuid),public.list_tuition_signing(text,timestamptz,uuid,timestamptz),public.configure_tuition_signing(boolean),public.delete_tuition_signing(uuid,text)from public,anon,authenticated;
grant execute on function public.tuition_signing_info(),public.submit_tuition_signing(jsonb,uuid)to anon,authenticated;
grant execute on function public.can_manage_tuition_signing(),public.list_tuition_signing(text,timestamptz,uuid,timestamptz),public.configure_tuition_signing(boolean),public.delete_tuition_signing(uuid,text)to authenticated;
notify pgrst,'reload schema';
commit;
