-- Authorized, literal, server-side search across the whole loan-challenge register.
begin;
create or replace function public.search_loan_challenges(
 p_group text default 'all',p_search text default '',p_before timestamptz default null,
 p_before_id uuid default null,p_snapshot timestamptz default null
)returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;cutoff timestamptz:=coalesce(p_snapshot,clock_timestamp());
 query text;
begin
 if not public.can_manage_loan_challenges()then raise exception 'NOT_AUTHORIZED'using errcode='42501';end if;
 if char_length(coalesce(p_search,''))>100 then raise exception 'INVALID_SEARCH'using errcode='22023';end if;
 query:=lower(regexp_replace(btrim(coalesce(p_search,'')),'[[:space:]]+',' ','g'));
 if p_group is null or p_group not in('all','sims','tuition','boom','transfer','continuing')or(p_before is null)<>(p_before_id is null)then raise exception 'INVALID_FILTER';end if;
 with filtered as(
  select c.id,c.reference,c.full_name,c.registration_number,c.index_number,c.phone,c.gender,
   c.missing_continuing_allocation,c.missing_transfer,c.missing_sims_allocation,c.missing_tuition_disbursement,c.missing_boom_disbursement,c.created_at,c.updated_at
  from public.loan_challenges c where c.created_at<=cutoff
  and(case p_group when 'sims'then c.missing_sims_allocation when 'tuition'then c.missing_tuition_disbursement when 'boom'then c.missing_boom_disbursement when 'transfer'then c.missing_transfer when 'continuing'then c.missing_continuing_allocation else true end)
  and not exists(select 1 from unnest(string_to_array(query,' '))as word(value)
   where strpos(lower(concat_ws(' ',c.full_name,c.registration_number,c.index_number,c.phone,c.reference)),word.value)=0)
 ),page as(
  select *from filtered where p_before is null or(created_at,id)<(p_before,p_before_id)
  order by created_at desc,id desc limit 200
 )select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page)order by created_at desc,id desc)from page),'[]'::jsonb),'total',(select count(*)from filtered),'snapshot',cutoff)into result;
 return result;
end;$$;
revoke all on function public.search_loan_challenges(text,text,timestamptz,uuid,timestamptz)from public,anon,authenticated;
grant execute on function public.search_loan_challenges(text,text,timestamptz,uuid,timestamptz)to authenticated;
notify pgrst,'reload schema';
commit;
