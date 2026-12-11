-- Server-side password-change proof and narrow write permissions.
-- Apply after 031. No accounts, submissions, files or passwords are deleted.
begin;
create table if not exists public.staff_password_change_guards(
 profile_id uuid primary key references public.profiles(id) on delete cascade,
 password_fingerprint text not null check(password_fingerprint~'^[0-9a-f]{64}$')
);
alter table public.staff_password_change_guards enable row level security;
revoke all on public.staff_password_change_guards from public,anon,authenticated;
-- Fingerprint the already-hashed Auth password; never copy a password or token.
insert into public.staff_password_change_guards(profile_id,password_fingerprint)
 select p.id,encode(sha256(convert_to(coalesce(u.encrypted_password,''),'UTF8')),'hex')
 from public.profiles p join auth.users u on u.id=p.id where p.must_change_password
 on conflict(profile_id)do nothing;
create or replace function public.capture_staff_password_guard()returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.must_change_password then
  insert into public.staff_password_change_guards(profile_id,password_fingerprint)
   select new.id,encode(sha256(convert_to(coalesce(u.encrypted_password,''),'UTF8')),'hex')from auth.users u where u.id=new.id
   on conflict(profile_id)do update set password_fingerprint=excluded.password_fingerprint;
 end if;
 return new;
end;$$;
create or replace function public.enforce_staff_password_change()returns trigger
language plpgsql security definer set search_path='' as $$
declare previous text;current_password text;
begin
 if old.must_change_password and not new.must_change_password then
  select password_fingerprint into previous from public.staff_password_change_guards where profile_id=old.id;
  select encrypted_password into current_password from auth.users where id=old.id;
  if previous is null or current_password is null or current_password=''or previous=encode(sha256(convert_to(current_password,'UTF8')),'hex')then
   raise exception 'PASSWORD_CHANGE_REQUIRED'using errcode='42501';
  end if;
 end if;
 return new;
end;$$;
drop trigger if exists capture_staff_password_guard on public.profiles;
create trigger capture_staff_password_guard after insert or update of must_change_password on public.profiles
 for each row execute function public.capture_staff_password_guard();
drop trigger if exists enforce_staff_password_change on public.profiles;
create trigger enforce_staff_password_change before update of must_change_password on public.profiles
 for each row execute function public.enforce_staff_password_change();
revoke all on function public.capture_staff_password_guard(),public.enforce_staff_password_change()from public,anon,authenticated;
create or replace function public.clear_must_change_password()returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid()and active and role in('super_admin','admin','leader'))then
  raise exception 'NOT_AUTHORIZED'using errcode='42501';
 end if;
 update public.profiles set must_change_password=false where id=auth.uid()and must_change_password;
end;$$;
revoke all on function public.clear_must_change_password()from public,anon;
grant execute on function public.clear_must_change_password()to authenticated;

create or replace function public.is_staff()returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role in('super_admin','admin','leader'));
$$;
create or replace function public.is_super_admin()returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role='super_admin');
$$;
create or replace function public.is_admin()returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role='admin');
$$;
create or replace function public.is_leader()returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid()and active and not must_change_password and role='leader');
$$;
create or replace function public.has_permission(p_key text)returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select role='super_admin'or(role='admin'and permissions->>p_key='true')from public.profiles where id=auth.uid()and active and not must_change_password),false);
$$;
create or replace function public.is_executive_leader()returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles pr join public.leadership_positions pos on pos.key=pr.position and pos.active
 where pr.id=auth.uid()and pr.active and not pr.must_change_password and pr.role='leader'and pos.sees_all_ministries);
$$;

-- Restrictive policies intersect the old permissive policies, including ALL.
-- They leave reference reads and unrelated storage buckets unchanged.
do $$declare tab text;begin
 foreach tab in array array['academic_years','faculties','departments','programmes']loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('drop policy if exists strict_reference_insert on public.%I',tab);
  execute format('create policy strict_reference_insert on public.%I as restrictive for insert to authenticated with check(public.has_permission(''manage_settings''))',tab);
  execute format('drop policy if exists strict_reference_update on public.%I',tab);
  execute format('create policy strict_reference_update on public.%I as restrictive for update to authenticated using(public.has_permission(''manage_settings''))with check(public.has_permission(''manage_settings''))',tab);
  execute format('drop policy if exists strict_reference_delete on public.%I',tab);
  execute format('create policy strict_reference_delete on public.%I as restrictive for delete to authenticated using(public.has_permission(''manage_settings''))',tab);
 end loop;
end;$$;
create or replace function public.can_write_public_bucket(p_bucket text)returns boolean
language sql stable security definer set search_path='' as $$
 select case p_bucket when 'leader-photos'then public.is_super_admin()
 when 'rucu-documents'then public.has_permission('manage_documents')
 else true end;
$$;
revoke all on function public.can_write_public_bucket(text)from public,anon;
grant execute on function public.can_write_public_bucket(text)to authenticated;
drop policy if exists strict_public_bucket_insert on storage.objects;
create policy strict_public_bucket_insert on storage.objects as restrictive for insert to authenticated
 with check(public.can_write_public_bucket(bucket_id));
drop policy if exists strict_public_bucket_update on storage.objects;
create policy strict_public_bucket_update on storage.objects as restrictive for update to authenticated
 using(public.can_write_public_bucket(bucket_id))with check(public.can_write_public_bucket(bucket_id));
drop policy if exists strict_public_bucket_delete on storage.objects;
create policy strict_public_bucket_delete on storage.objects as restrictive for delete to authenticated
 using(public.can_write_public_bucket(bucket_id));
create or replace function public.is_heslb_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true and not p.must_change_password
      and (
        p.role = 'super_admin'
        or (
          p.role in ('leader', 'admin')
          and ((p.role = 'leader' and p.position in('minister','deputy_minister')) or (p.role='admin' and p.permissions->>'manage_heslb_beneficiaries'='true'))
          and exists (
            select 1
            from public.ministries m
            where m.id = p.ministry_id
              and m.active = true
              and regexp_replace(lower(btrim(m.name)), '[^a-z0-9]', '', 'g') in (
                'loansandempowerment',
                'loansempowerment',
                'ministryofloansandempowerment',
                'ministryofloansempowerment',
                'mikoponauwezeshaji',
                'wizarayamikoponauwezeshaji'
              )
          )
        )
      )
  );
$$;


notify pgrst,'reload schema';
commit;
