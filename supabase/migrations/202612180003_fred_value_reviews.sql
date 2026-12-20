-- Allow staff to verify monthly FEDFUNDS values separately from release dates.
create or replace view public.international_review_desk with (security_invoker=true) as
  select q.*, v.reviewed_at as value_reviewed_at, v.reason as value_reason,
    (v.candidate_id is null and q.series_id in ('fred-us-fedfunds','wb-nga-inflation','eia-nga-production','eia-nga-consumption')
      and not exists(select 1 from public.economic_observations o
        where o.series_id=q.series_id and o.period_end=q.period_end)) as can_review_value
  from public.international_queue q
  left join public.international_value_reviews v on v.candidate_id=q.id;
revoke all on public.international_review_desk from public,anon,authenticated,sfi_collector;
grant select on public.international_review_desk to service_role;

create or replace function public.approve_international_value(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  c public.international_candidates%rowtype;
  dataset text;
  src uuid;
begin
  if not exists(select 1 from public.platform_admins where user_id=p_actor)
    and not exists(select 1 from public.platform_staff where user_id=p_actor and role in ('analyst','editor')) then
    raise exception 'Staff review required' using errcode='42501';
  end if;
  select * into strict c from public.international_candidates where id=p_id;
  -- Serialize with staging and dated review. Never displace an existing version.
  select dataset_id into strict dataset from public.economic_series where id=c.series_id for update;
  if c.series_id not in ('fred-us-fedfunds','wb-nga-inflation','eia-nga-production','eia-nga-consumption')
    or not exists(select 1 from public.international_queue where id=c.id)
    or exists(select 1 from public.economic_observations where series_id=c.series_id and period_end=c.period_end)
    or public.collection_licence(c.series_id) is distinct from c.licence_id
    or p_reason is null or p_reason !~ '[^[:space:]]' then
    raise exception 'Ineligible value review';
  end if;
  insert into public.source_records(dataset_id,job_id,provider_record_id,source_uri,source_page,retrieved_at,content_sha256)
  values(dataset,c.job_id,
    (case c.series_id when 'fred-us-fedfunds' then 'FEDFUNDS'
      when 'wb-nga-inflation' then 'NGA/FP.CPI.TOTL.ZG'
      when 'eia-nga-production' then 'INTL.57-1-NGA-TBPD.M'
      else 'INTL.5-2-NGA-TBPD.A' end)||'/'||c.period_end,
    c.source_uri,1,c.retrieved_at,
    encode(sha256(convert_to('value-only/'||to_jsonb(c)::text,'UTF8')),'hex')) returning id into src;
  if not public.is_displayable_source(src) then raise exception 'Display disabled'; end if;
  insert into public.international_value_reviews(candidate_id,source_id,reviewer,reason)
    values(c.id,src,p_actor,p_reason);
end $$;
revoke all on function public.approve_international_value(uuid,uuid,text) from public,anon,authenticated,sfi_collector;
grant execute on function public.approve_international_value(uuid,uuid,text) to service_role;
