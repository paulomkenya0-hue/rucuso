-- Anonymous usage estimates, not verified people or a security audit log.
begin;
create table if not exists public.ru_usage_sessions(
 id uuid primary key, first_seen timestamptz not null default now(),
 last_seen timestamptz not null default now(), last_click timestamptz
);
create index if not exists ru_usage_last_seen on public.ru_usage_sessions(last_seen);
create table if not exists public.ru_usage_visits(
 session_id uuid not null references public.ru_usage_sessions(id),
 hour_start timestamptz not null, click_count integer not null default 0,
 primary key(session_id,hour_start)
);
create index if not exists ru_usage_visit_hour on public.ru_usage_visits(hour_start);
create table if not exists public.ru_usage_receipts(
 session_id uuid not null references public.ru_usage_sessions(id), event_id uuid not null,
 action text not null, created_at timestamptz not null default now(),
 primary key(session_id,event_id)
);
create index if not exists ru_usage_receipt_time on public.ru_usage_receipts(created_at);
alter table public.ru_usage_sessions enable row level security;
alter table public.ru_usage_visits enable row level security;
alter table public.ru_usage_receipts enable row level security;
revoke all on public.ru_usage_sessions,public.ru_usage_visits,public.ru_usage_receipts from public,anon,authenticated;

create or replace function public.ru_usage_stats()returns jsonb
language sql stable security definer set search_path='' as $$
 with bounds as(select now()as t,date_trunc('hour',now())as h,
 (date_trunc('day',now()at time zone 'Africa/Dar_es_Salaam')at time zone 'Africa/Dar_es_Salaam')as d)
 select jsonb_build_object(
 'total_sessions',(select count(*)from public.ru_usage_sessions),
 'active_sessions',(select count(*)from public.ru_usage_sessions,bounds where last_seen>t-interval '5 minutes'),
 'today_sessions',(select count(distinct session_id)from public.ru_usage_visits,bounds where hour_start>=d),
 'hour_sessions',(select count(*)from public.ru_usage_visits,bounds where hour_start=h),
 'today_clicks',(select coalesce(sum(click_count),0)from public.ru_usage_visits,bounds where hour_start>=d),
 'hour_clicks',(select coalesce(sum(click_count),0)from public.ru_usage_visits,bounds where hour_start=h),
 'server_now',now(),'timezone','Africa/Dar_es_Salaam')
$$;

create or replace function public.ru_usage_event(p_session uuid,p_event uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();h timestamptz;seen timestamptz;lastclick timestamptz;n integer;
begin
 if p_session is null or p_event is null or p_action is null or p_action not in
 ('heartbeat','find_services','track','ai','service','leader','parliament','link')then
 raise exception 'INVALID_USAGE_EVENT';end if;
 h:=date_trunc('hour',t);
 insert into public.ru_usage_sessions(id,first_seen,last_seen)values(p_session,t,t)on conflict do nothing;
 -- Lock one session: concurrent duplicate events cannot increment twice.
 select last_seen,last_click into seen,lastclick from public.ru_usage_sessions where id=p_session for update;
 if t-seen>=interval '30 seconds' then
 update public.ru_usage_sessions set last_seen=t where id=p_session;end if;
 insert into public.ru_usage_visits(session_id,hour_start)values(p_session,h)on conflict do nothing;
 if p_action='heartbeat'then return jsonb_build_object('accepted',true);end if;
 if exists(select 1 from public.ru_usage_receipts where session_id=p_session and event_id=p_event)then
 return jsonb_build_object('accepted',true,'duplicate',true);end if;
 select click_count into n from public.ru_usage_visits where session_id=p_session and hour_start=h;
 if n>=120 or(lastclick is not null and t-lastclick<interval '500 milliseconds')then
 return jsonb_build_object('accepted',false,'reason','RATE_LIMIT');end if;
 insert into public.ru_usage_receipts(session_id,event_id,action,created_at)values(p_session,p_event,p_action,t);
 update public.ru_usage_visits set click_count=click_count+1 where session_id=p_session and hour_start=h;
 update public.ru_usage_sessions set last_click=t where id=p_session;
 return jsonb_build_object('accepted',true,'duplicate',false);
end $$;
revoke all on function public.ru_usage_stats()from public,anon,authenticated;
revoke all on function public.ru_usage_event(uuid,uuid,text)from public,anon,authenticated;
grant execute on function public.ru_usage_stats()to anon,authenticated;
grant execute on function public.ru_usage_event(uuid,uuid,text)to anon,authenticated;
notify pgrst,'reload schema';
commit;
