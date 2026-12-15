-- Operator-staged evidence only. No direct client writes or automatic approvals.
create table public.international_corrections (
 id uuid primary key default gen_random_uuid(),
 original_id bigint unique not null references public.international_reviews(observation_id),
 release_date date not null,
 note text not null check(length(btrim(note)) between 10 and 500),
 evidence text not null check(evidence ~ '^https://(www[.]eia[.]gov|datahelpdesk[.]worldbank[.]org|datatopics[.]worldbank[.]org)/'),
 created_at timestamptz not null default now()
);
alter table public.international_corrections enable row level security;
revoke all on public.international_corrections from public,anon,authenticated,service_role,sfi_collector;
grant select on public.international_corrections to service_role;

create view public.international_correction_queue with (security_invoker=true) as
 select f.id,f.original_id,f.release_date,f.note,f.evidence,c.series_id,c.period_start,c.period_end,
   c.reported,o.published_at as original_date,r.reason as original_note
 from public.international_corrections f
 join public.international_reviews r on r.observation_id=f.original_id
 join public.international_candidates c on c.id=r.candidate_id
 join public.economic_observations o on o.id=f.original_id
 where o.review_status='approved' and r.decision='approve';
revoke all on public.international_correction_queue from public,anon,authenticated,sfi_collector;
grant select on public.international_correction_queue to service_role;

create function public.approve_international_corrections(p_actor uuid,p_series text,p_ids uuid[])
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 f record; prior public.economic_observations%rowtype; src uuid; obs bigint; n int:=0;
begin
 if not exists(select 1 from public.platform_admins where user_id=p_actor)
 and not exists(select 1 from public.platform_staff where user_id=p_actor and role in ('analyst','editor')) then
   raise exception 'Staff review required' using errcode='42501';
 end if;
 if p_series not in ('wb-nga-gdp-usd','eia-us-crude-production') or coalesce(cardinality(p_ids),0) not between 1 and 24 then
   raise exception 'Invalid correction batch';
 end if;
 perform 1 from public.economic_series where id=p_series for update;
 for f in
   select q.*,c.licence_id,c.retrieved_at from public.international_correction_queue q
   join public.international_reviews r on r.observation_id=q.original_id
   join public.international_candidates c on c.id=r.candidate_id
   where q.id=any(p_ids) and q.series_id=p_series order by q.period_start
 loop
   select * into strict prior from public.economic_observations where id=f.original_id
    and series_id=p_series and period_start=f.period_start and period_end=f.period_end
    and review_status='approved' and value=f.reported::numeric for update;
   if public.collection_licence(p_series) is distinct from f.licence_id
    or not public.is_displayable_source(prior.source_record_id)
    or f.release_date not between f.period_end and (f.retrieved_at at time zone 'UTC')::date then
     raise exception 'Invalid licence or release date';
   end if;
   insert into public.source_records(dataset_id,job_id,provider_record_id,source_uri,source_page,retrieved_at,published_at,content_sha256)
    select dataset_id,job_id,provider_record_id,source_uri,source_page,retrieved_at,
      f.release_date::timestamp at time zone 'UTC',
      encode(sha256(convert_to(content_sha256||to_jsonb(f)::text,'UTF8')),'hex')
    from public.source_records where id=prior.source_record_id returning id into strict src;
   if not public.is_displayable_source(src) then raise exception 'Display disabled'; end if;
   insert into public.economic_observations(series_id,period_start,period_end,value,published_at,source_record_id,
     version,supersedes_id,correction_reason)
    values(p_series,prior.period_start,prior.period_end,prior.value,f.release_date::timestamp at time zone 'UTC',
       src,prior.version+1,prior.id,f.note) returning id into obs;
   update public.economic_observations set review_status='approved',reviewed_by=p_actor,reviewed_at=now() where id=obs;
   n:=n+1;
 end loop;
 if n<>cardinality(p_ids) then raise exception 'Stale or duplicate correction'; end if;
 return n;
end $$;
revoke all on function public.approve_international_corrections(uuid,text,uuid[]) from public,anon,authenticated,sfi_collector;
grant execute on function public.approve_international_corrections(uuid,text,uuid[]) to service_role;
