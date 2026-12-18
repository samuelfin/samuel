-- Extend the existing, staff-only versioned correction workflow to Nigeria consumption.
create or replace function public.approve_international_corrections(p_actor uuid,p_series text,p_ids uuid[])
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 f record; prior public.economic_observations%rowtype; src uuid; obs bigint; n int:=0;
begin
 if not exists(select 1 from public.platform_admins where user_id=p_actor)
 and not exists(select 1 from public.platform_staff where user_id=p_actor and role in ('analyst','editor')) then
   raise exception 'Staff review required' using errcode='42501';
 end if;
 if p_series not in ('wb-nga-gdp-usd','eia-us-crude-production','eia-nga-consumption') or coalesce(cardinality(p_ids),0) not between 1 and 24 then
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
