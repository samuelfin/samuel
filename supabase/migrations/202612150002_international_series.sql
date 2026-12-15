-- Metadata only. An operator links each dataset to its own reviewed licence.
insert into public.data_providers(id,name,short_name,website,access_model,rights_status) values
 ('world_bank','World Bank','World Bank','https://data.worldbank.org/','licensed_api','per_document'),
 ('eia','U.S. Energy Information Administration','EIA','https://www.eia.gov/','licensed_api','per_document')
on conflict (id) do nothing;
insert into public.datasets(id,provider_id,description,frequency) values
 ('world_bank.nga_gdp','world_bank','WDI NY.GDP.MKTP.CD, Nigeria','annual'),
 ('eia.us_crude','eia','PET.MCRFPUS2.M, United States','monthly')
on conflict (id) do nothing;
insert into public.economic_series(id,dataset_id,provider_id,name,unit,magnitude,frequency,definition) values
 ('wb-nga-gdp-usd','world_bank.nga_gdp','world_bank','Nigeria GDP (current US$)','USD','units','annual','Annual nominal GDP in current US dollars from World Development Indicators.'),
 ('eia-us-crude-production','eia.us_crude','eia','US crude oil field production','barrels_per_day','thousands','monthly','Average US field production of crude oil in thousands of barrels per day.')
on conflict (id) do nothing;

-- The private evidence is append-only. Public source records contain no raw payload.
create table if not exists public.international_candidates (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null references public.ingestion_jobs,
 series_id text not null references public.economic_series,
 licence_id uuid not null references public.data_licences,
 period_start date not null,
 period_end date not null,
 reported text not null check (reported ~ '^[0-9]{1,20}([.][0-9]{1,18})?$'),
 source_uri text not null,
 retrieved_at timestamptz not null default clock_timestamp()
);
create index if not exists international_period_idx on public.international_candidates(series_id,period_end,retrieved_at desc);
create table if not exists public.international_reviews (
 candidate_id uuid primary key references public.international_candidates,
 reviewer uuid not null references auth.users,
 reviewed_at timestamptz not null default now(),
 decision text not null check (decision in ('approve','reject')),
 reason text not null check (length(btrim(reason)) between 1 and 500),
 observation_id bigint unique references public.economic_observations,
 check ((decision='approve') = (observation_id is not null))
);
alter table public.international_candidates enable row level security;
alter table public.international_reviews enable row level security;
revoke all on public.international_candidates,public.international_reviews from public,anon,authenticated,service_role,sfi_collector;

create or replace function public.collection_licence(p_series text) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
 select l.id from public.economic_series s
 join public.datasets d on d.id=s.dataset_id and s.provider_id=d.provider_id
 join public.data_licences l on d.licence_id=l.id and l.provider_id=d.provider_id
 where s.id=p_series and (s.id,d.id,d.provider_id) in (
   ('wb-nga-gdp-usd','world_bank.nga_gdp','world_bank'),
   ('eia-us-crude-production','eia.us_crude','eia'))
 and l.status='active' and l.allows_collection and l.raw_retention_days is null
 and nullif(btrim(l.contract_ref),'') is not null
 and (l.valid_from is null or l.valid_from<=current_date)
 and (l.valid_to is null or l.valid_to>=current_date)
$$;

create or replace function public.stage_international(p_series text,p_licence uuid,p_rows jsonb,p_trigger text)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 dataset text; job uuid; item jsonb; first_day date; last_day date; annual boolean;
 received integer; accepted integer:=0; previous text; seen date[]:='{}';
begin
 if p_series is null or p_licence is null or public.collection_licence(p_series) is distinct from p_licence then
   raise exception 'Collection not permitted' using errcode='42501';
 end if;
 select dataset_id into strict dataset from public.economic_series where id=p_series for update;
 annual:=p_series='wb-nga-gdp-usd';
 received:=jsonb_array_length(p_rows);
 if received is null or received not between 1 and 12 or pg_column_size(p_rows)>8192
    or p_trigger is null or p_trigger not in ('scheduled','manual','backfill') then
   raise exception 'Invalid batch';
 end if;
 insert into public.ingestion_jobs(dataset_id,trigger,status,records_received,started_at)
 values(dataset,p_trigger,'running',received,now()) returning id into job;
 for item in select value from jsonb_array_elements(p_rows) loop
   if jsonb_typeof(item->'value') is distinct from 'string' or jsonb_typeof(item->'period') is distinct from 'string'
      or item - 'value' - 'period' <> '{}'::jsonb
      or (item->>'period') !~ (case when annual then '^[0-9]{4}$' else '^[0-9]{4}-[0-9]{2}$' end)
      or (item->>'value') !~ '^[0-9]{1,20}([.][0-9]{1,18})?$' then
     raise exception 'Invalid period or value';
   end if;
   first_day:=((item->>'period') || case when annual then '-01-01' else '-01' end)::date;
   last_day:=(first_day + case when annual then interval '1 year' else interval '1 month' end)::date - 1;
   if last_day>=current_date or last_day=any(seen) then raise exception 'Invalid or repeated period'; end if;
   seen:=array_append(seen,last_day);
   select reported into previous from public.international_candidates
    where series_id=p_series and period_end=last_day and licence_id=p_licence
    order by retrieved_at desc limit 1;
   if previous::numeric=(item->>'value')::numeric then continue; end if;
   insert into public.international_candidates(job_id,series_id,licence_id,period_start,period_end,reported,source_uri)
   values(job,p_series,p_licence,first_day,last_day,item->>'value',
     case when annual then 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD?locations=NG'
          else 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?f=M&n=PET&s=MCRFPUS2' end);
   accepted:=accepted+1;
 end loop;
 update public.ingestion_jobs set status='succeeded',records_accepted=accepted,
   records_duplicate=received-accepted,finished_at=clock_timestamp() where id=job;
 return accepted;
end $$;

create or replace view public.international_queue with (security_invoker=true) as
 select c.*,s.name,s.unit,s.magnitude from public.international_candidates c
 join public.economic_series s on s.id=c.series_id
 where not exists(select 1 from public.international_reviews r where r.candidate_id=c.id)
 and not exists(select 1 from public.international_candidates n where n.series_id=c.series_id
   and n.period_end=c.period_end and n.retrieved_at>c.retrieved_at);
revoke all on public.international_queue from public,anon,authenticated,sfi_collector;
grant select on public.international_candidates,public.international_reviews,public.international_queue to service_role;

create or replace function public.review_international(p_actor uuid,p_id uuid,p_decision text,p_release date,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 c public.international_candidates%rowtype; prior public.economic_observations%rowtype;
 src uuid; obs bigint; dataset text;
begin
 if not exists(select 1 from public.platform_admins where user_id=p_actor)
   and not exists(select 1 from public.platform_staff where user_id=p_actor and role in ('analyst','editor')) then
   raise exception 'Staff review required' using errcode='42501';
 end if;
 select * into strict c from public.international_candidates where id=p_id;
 select dataset_id into strict dataset from public.economic_series where id=c.series_id for update;
 if not exists(select 1 from public.international_queue where id=c.id) then raise exception 'Stale review'; end if;
 if p_decision='approve' then
   if public.collection_licence(c.series_id) is distinct from c.licence_id or p_release is null
      or p_release<c.period_end or p_release>(c.retrieved_at at time zone 'UTC')::date then
     raise exception 'Verify licence and publication date';
   end if;
   select * into prior from public.economic_observations where series_id=c.series_id
     and period_start=c.period_start and period_end=c.period_end order by version desc limit 1;
   if prior.published_at::date>p_release then raise exception 'Older release'; end if;
   insert into public.source_records(dataset_id,job_id,provider_record_id,source_uri,source_page,retrieved_at,published_at,content_sha256)
   values(dataset,c.job_id,
     (case when c.series_id='wb-nga-gdp-usd' then 'NGA/NY.GDP.MKTP.CD' else 'PET.MCRFPUS2.M' end)||'/'||c.period_end,
     c.source_uri,1,c.retrieved_at,p_release::timestamp at time zone 'UTC',
     encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex')) returning id into src;
   if not public.is_displayable_source(src) then raise exception 'Display disabled'; end if;
   insert into public.economic_observations(series_id,period_start,period_end,value,published_at,source_record_id,version,supersedes_id,correction_reason)
    values(c.series_id,c.period_start,c.period_end,c.reported::numeric,p_release::timestamp at time zone 'UTC',
      src,coalesce(prior.version,0)+1,prior.id,case when prior.id is not null then 'Revised provider release' end)
    returning id into obs;
   update public.economic_observations set review_status='approved',reviewed_by=p_actor,reviewed_at=now() where id=obs;
 end if;
 insert into public.international_reviews(candidate_id,reviewer,decision,reason,observation_id)
 values(p_id,p_actor,p_decision,p_reason,obs);
end $$;

-- Signed-in readers have a table-level SELECT grant. Limit this policy to
-- approved, payload-free citations for these two specific feeds.
drop policy if exists international_citations on public.source_records;
create policy international_citations on public.source_records for select to authenticated using (
 dataset_id in ('world_bank.nga_gdp','eia.us_crude') and payload is null and public.is_displayable_source(id)
 and exists(select 1 from public.economic_observations o where o.source_record_id=source_records.id and o.review_status='approved')
);
revoke all on function public.collection_licence(text),public.stage_international(text,uuid,jsonb,text),
 public.review_international(uuid,uuid,text,date,text) from public,anon,authenticated,service_role,sfi_collector;
grant execute on function public.collection_licence(text),public.stage_international(text,uuid,jsonb,text) to sfi_collector;
grant execute on function public.review_international(uuid,uuid,text,date,text) to service_role;
