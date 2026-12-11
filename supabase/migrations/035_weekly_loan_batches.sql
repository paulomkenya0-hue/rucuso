-- Weekly intake and immutable closed exports. Monday 08:00 to Friday 17:00, Tanzania.
begin;
create table if not exists public.loan_batches(
 id uuid primary key default gen_random_uuid(),week_start date not null unique,
 label text not null,opens_at timestamptz not null,closes_at timestamptz not null,
 legacy boolean not null default false,sent_at timestamptz,sent_by uuid,
 check(closes_at>opens_at)
);
create table if not exists public.loan_batch_rows(
 batch_id uuid not null references public.loan_batches(id),record_id uuid not null,
 entry_kind text not null check(entry_kind in('new','correction')),
 revision bigint not null,payload jsonb not null,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 primary key(batch_id,record_id),check(not(payload?'tracking_token'))
);
create index if not exists loan_batch_rows_cursor on public.loan_batch_rows(batch_id,created_at desc,record_id desc);
alter table public.loan_batches enable row level security;
alter table public.loan_batch_rows enable row level security;
revoke all on public.loan_batches,public.loan_batch_rows from public,anon,authenticated;
alter table public.loan_challenges add column if not exists edit_version bigint not null default 1;
alter table public.loan_challenge_settings add column if not exists batches_initialized boolean not null default false;

-- Internal clock/window helpers are not exposed to clients; tests override the clock only in an isolated database.
create or replace function public.loan_batch_now()returns timestamptz language sql volatile set search_path='' as $$select clock_timestamp();$$;
create or replace function public.loan_week_window(p_at timestamptz)returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('week_start',w::date,'opens_at',(w+interval '8 hours')at time zone 'Africa/Dar_es_Salaam',
 'closes_at',(w+interval '4 days 17 hours')at time zone 'Africa/Dar_es_Salaam',
 'next_opens_at',(case when p_at<(w+interval '8 hours')at time zone 'Africa/Dar_es_Salaam'then w+interval '8 hours'else w+interval '7 days 8 hours'end)at time zone 'Africa/Dar_es_Salaam')
 from(select date_trunc('week',p_at at time zone 'Africa/Dar_es_Salaam')as w)s;
$$;
create or replace function public.current_loan_batch()returns public.loan_batches
language plpgsql security definer set search_path='' as $$
declare w jsonb:=public.loan_week_window(public.loan_batch_now());b public.loan_batches;
begin
 insert into public.loan_batches(week_start,label,opens_at,closes_at)
 values((w->>'week_start')::date,'Wiki ya '||(w->>'week_start'),(w->>'opens_at')::timestamptz,(w->>'closes_at')::timestamptz)
 on conflict(week_start)do nothing;
 select *into b from public.loan_batches where week_start=(w->>'week_start')::date;
 return b;
end;$$;
create or replace function public.loan_record_snapshot(r public.loan_challenges)returns jsonb
language sql immutable set search_path='' as $$select to_jsonb(r)-'tracking_token'-'beneficiary_confirmed'-'consent';$$;
revoke all on function public.loan_batch_now(),public.loan_week_window(timestamptz),public.current_loan_batch(),public.loan_record_snapshot(public.loan_challenges)from public,anon,authenticated;

-- All records already collected are UNSENT and belong in the first batch.
do $$declare initialized boolean;b public.loan_batches;begin
 select batches_initialized into initialized from public.loan_challenge_settings where id=1 for update;
 if not found then raise exception 'MISSING_LOAN_SETTINGS';end if;
 if not initialized then
  b:=public.current_loan_batch();
  update public.loan_batches set label='Batch ya kuanzia · '||b.week_start::text where id=b.id;
  insert into public.loan_batch_rows(batch_id,record_id,entry_kind,revision,payload)
   select b.id,c.id,'new',c.edit_version,public.loan_record_snapshot(c)from public.loan_challenges c;
  update public.loan_challenge_settings set batches_initialized=true,is_open=true where id=1;
 end if;
end;$$;

create or replace function public.guard_loan_batch_row()returns trigger
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;t timestamptz;v_id uuid;
begin
 if tg_op='DELETE'then v_id:=old.batch_id;else v_id:=new.batch_id;end if;
 select *into b from public.loan_batches where id=v_id for share;
 t:=public.loan_batch_now();
 if not found or b.sent_at is not null or t<b.opens_at or t>=b.closes_at then raise exception 'BATCH_LOCKED'using errcode='42501';end if;
 if tg_op='UPDATE'and(new.batch_id<>old.batch_id or new.record_id<>old.record_id or new.created_at<>old.created_at)then raise exception 'BATCH_LOCKED'using errcode='42501';end if;
 if tg_op='DELETE'then return old;else return new;end if;
end;$$;
drop trigger if exists guard_loan_batch_row on public.loan_batch_rows;
create trigger guard_loan_batch_row before insert or update or delete on public.loan_batch_rows for each row execute function public.guard_loan_batch_row();
create or replace function public.guard_loan_record_schedule()returns trigger
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;t timestamptz:=public.loan_batch_now();enabled boolean;
begin
 b:=public.current_loan_batch();select is_open into enabled from public.loan_challenge_settings where id=1;
 if enabled is distinct from true then raise exception 'INTAKE_CLOSED';end if;
 if b.sent_at is not null or t<b.opens_at or t>=b.closes_at then raise exception 'SCHEDULE_CLOSED';end if;
 if tg_op='UPDATE'then
  new.edit_version:=old.edit_version+case when(public.loan_record_snapshot(new)-'updated_at'-'edit_version')is distinct from(public.loan_record_snapshot(old)-'updated_at'-'edit_version')then 1 else 0 end;
 else new.edit_version:=1;end if;
 return new;
end;$$;
drop trigger if exists guard_loan_record_schedule on public.loan_challenges;
create trigger guard_loan_record_schedule before insert or update on public.loan_challenges for each row execute function public.guard_loan_record_schedule();
create or replace function public.capture_loan_batch_change()returns trigger
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;t timestamptz:=public.loan_batch_now();
begin
 b:=public.current_loan_batch();t:=public.loan_batch_now();
 if tg_op='DELETE'then
  -- Closed/sent snapshots are retained. Only a currently open batch entry can be removed.
  if t>=b.opens_at and t<b.closes_at and b.sent_at is null then delete from public.loan_batch_rows where batch_id=b.id and record_id=old.id;end if;
  return old;
 end if;
 if tg_op='UPDATE'and new.edit_version=old.edit_version then return new;end if;
 insert into public.loan_batch_rows(batch_id,record_id,entry_kind,revision,payload)
 values(b.id,new.id,case when tg_op='INSERT'then 'new'else 'correction'end,new.edit_version,public.loan_record_snapshot(new))
 on conflict(batch_id,record_id)do update set revision=excluded.revision,payload=excluded.payload,updated_at=clock_timestamp();
 return new;
end;$$;
drop trigger if exists capture_loan_batch_change on public.loan_challenges;
create trigger capture_loan_batch_change after insert or update or delete on public.loan_challenges for each row execute function public.capture_loan_batch_change();
revoke all on function public.guard_loan_batch_row(),public.guard_loan_record_schedule(),public.capture_loan_batch_change()from public,anon,authenticated;

create or replace function public.loan_challenges_info()returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;t timestamptz:=public.loan_batch_now();enabled boolean;w jsonb:=public.loan_week_window(t);
begin
 b:=public.current_loan_batch();select is_open into enabled from public.loan_challenge_settings where id=1;
 return jsonb_build_object('is_open',coalesce(enabled,false)and b.sent_at is null and t>=b.opens_at and t<b.closes_at,'manually_open',enabled,'scheduled_open',b.sent_at is null and t>=b.opens_at and t<b.closes_at,
 'timezone','Africa/Dar_es_Salaam','server_now',t,'opens_at',b.opens_at,'closes_at',b.closes_at,'next_opens_at',w->'next_opens_at','batch_label',b.label);
end;$$;

create or replace function public.loan_batches_list()returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_batch public.loan_batches;t timestamptz:=public.loan_batch_now();result jsonb;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 current_batch:=public.current_loan_batch();
 select coalesce(jsonb_agg(to_jsonb(q)order by q.opens_at desc),'[]'::jsonb)into result from(
 select b.id,b.label,b.opens_at,b.closes_at,b.sent_at,b.legacy,
 case when b.sent_at is not null then 'sent'when t<b.opens_at then 'upcoming'when t>=b.closes_at then 'closed'else 'open'end as status,
 count(r.record_id)filter(where r.entry_kind='new')as new_count,count(r.record_id)filter(where r.entry_kind='correction')as correction_count
 from public.loan_batches b left join public.loan_batch_rows r on r.batch_id=b.id group by b.id)q;
 return jsonb_build_object('current_batch_id',current_batch.id,'batches',result,'server_now',t);
end;$$;
create or replace function public.mark_loan_batch_sent(p_batch uuid)returns void
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 select *into b from public.loan_batches where id=p_batch for update;
 if not found then raise exception 'BATCH_NOT_FOUND';end if;
 if b.sent_at is not null then return;end if;
 if public.loan_batch_now()<b.closes_at then raise exception 'BATCH_NOT_CLOSED';end if;
 if not exists(select 1 from public.loan_batch_rows where batch_id=b.id)then raise exception 'BATCH_EMPTY';end if;
 update public.loan_batches set sent_at=public.loan_batch_now(),sent_by=auth.uid()where id=b.id;
 insert into public.audit_logs(actor_id,actor_label,action,details)select auth.uid(),full_name,'loan_batch_sent','batch='||b.id::text from public.profiles where id=auth.uid();
 if not found then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
end;$$;
revoke all on function public.loan_batches_list(),public.mark_loan_batch_sent(uuid)from public,anon,authenticated;
grant execute on function public.loan_batches_list(),public.mark_loan_batch_sent(uuid)to authenticated;

create or replace function public.search_loan_batch(
 p_batch uuid default null,p_kind text default 'new',p_group text default 'all',p_search text default '',
 p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null
)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());query text;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_kind is null or p_kind not in('new','correction','all')or p_group is null or p_group not in('all','sims','tuition','boom','transfer','continuing')or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_FILTER';end if;
 if char_length(coalesce(p_search,''))>100 then raise exception 'INVALID_SEARCH';end if;
 if p_batch is not null and not exists(select 1 from public.loan_batches where id=p_batch)then raise exception 'BATCH_NOT_FOUND';end if;
 query:=lower(regexp_replace(btrim(coalesce(p_search,'')),'[[:space:]]+',' ','g'));
 with source as(
  select public.loan_record_snapshot(c)||jsonb_build_object('entry_kind','registry','batch_label','Rekodi zote')as r,c.created_at as cursor_at,c.id as cursor_id
  from public.loan_challenges c where p_batch is null
  union all
  select e.payload||jsonb_build_object('id',e.record_id,'created_at',e.created_at,'entry_kind',e.entry_kind,'batch_label',b.label,'edit_version',e.revision),e.created_at,e.record_id
  from public.loan_batch_rows e join public.loan_batches b on b.id=e.batch_id where p_batch is not null and e.batch_id=p_batch and(p_kind='all'or e.entry_kind=p_kind)
 ),filtered as(
  select *from source where cursor_at<=cutoff
  and(case p_group when 'sims'then(r->>'missing_sims_allocation')::boolean when 'tuition'then(r->>'missing_tuition_disbursement')::boolean when 'boom'then(r->>'missing_boom_disbursement')::boolean when 'transfer'then(r->>'missing_transfer')::boolean when 'continuing'then(r->>'missing_continuing_allocation')::boolean else true end)
  and not exists(select 1 from unnest(string_to_array(query,' '))as word(value)
   where strpos(lower(concat_ws(' ',r->>'full_name',r->>'registration_number',r->>'index_number',r->>'phone',r->>'reference')),word.value)=0)
 ),page as(select *from filtered where p_before is null or(cursor_at,cursor_id)<(p_before,p_before_id)order by cursor_at desc,cursor_id desc limit 200)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(r order by cursor_at desc,cursor_id desc)from page),'[]'::jsonb),'total',(select count(*)from filtered),'snapshot',cutoff)into result;
 return result;
end;$$;
create or replace function public.loan_batch_totals(p_batch uuid default null,p_kind text default 'new')returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if p_kind is null or p_kind not in('new','correction','all')then raise exception 'INVALID_FILTER';end if;
 if p_batch is not null and not exists(select 1 from public.loan_batches where id=p_batch)then raise exception 'BATCH_NOT_FOUND';end if;
 with data as(
 select public.loan_record_snapshot(c)as r from public.loan_challenges c where p_batch is null
 union all select payload from public.loan_batch_rows where p_batch is not null and batch_id=p_batch and(p_kind='all'or entry_kind=p_kind)
 )select jsonb_build_object('all',count(*),'sims',count(*)filter(where(r->>'missing_sims_allocation')::boolean),'tuition',count(*)filter(where(r->>'missing_tuition_disbursement')::boolean),
 'boom',count(*)filter(where(r->>'missing_boom_disbursement')::boolean),'transfer',count(*)filter(where(r->>'missing_transfer')::boolean),'continuing',count(*)filter(where(r->>'missing_continuing_allocation')::boolean))into result from data;
 return result;
end;$$;
revoke all on function public.search_loan_batch(uuid,text,text,text,timestamptz,uuid,timestamptz),public.loan_batch_totals(uuid,text)from public,anon,authenticated;
grant execute on function public.search_loan_batch(uuid,text,text,text,timestamptz,uuid,timestamptz),public.loan_batch_totals(uuid,text)to authenticated;

-- Old cached clients default to THIS week's NEW registrations, not the global register.
create or replace function public.search_loan_challenges(p_group text default 'all',p_search text default '',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 b:=public.current_loan_batch();return public.search_loan_batch(b.id,'new',p_group,p_search,p_before,p_before_id,p_snapshot);
end;$$;
create or replace function public.list_loan_challenges(p_group text default 'all',p_before timestamptz default null,p_before_id uuid default null,p_snapshot timestamptz default null)returns jsonb
language plpgsql security definer set search_path='' as $$begin
 return public.search_loan_challenges(p_group,'',p_before,p_before_id,p_snapshot);
end;$$;
create or replace function public.loan_challenge_totals()returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.loan_batches;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 b:=public.current_loan_batch();return public.loan_batch_totals(b.id,'new');
end;$$;

revoke all on function public.loan_challenges_info()from public,anon,authenticated;
grant execute on function public.loan_challenges_info()to anon,authenticated;
revoke all on function public.search_loan_challenges(text,text,timestamptz,uuid,timestamptz),public.list_loan_challenges(text,timestamptz,uuid,timestamptz),public.loan_challenge_totals()from public,anon,authenticated;
grant execute on function public.search_loan_challenges(text,text,timestamptz,uuid,timestamptz),public.list_loan_challenges(text,timestamptz,uuid,timestamptz),public.loan_challenge_totals()to authenticated;

notify pgrst,'reload schema';
commit;
