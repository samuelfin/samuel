-- Phase 9: keyed, metered, rights-gated Data API.
-- No billing provider or NGX feed is wired here. Each returned record must have
-- an active source licence whose redistribution permission is explicit.

insert into public.entitlements (plan_id, feature, quota)
select id, 'api_access', null from public.subscription_plans where slug = 'free'
on conflict (plan_id, feature) do nothing;

-- The ownership/licensing position for SFI-compiled company financial histories
-- remains open. Keep this endpoint dark until the decision and rights review land.
insert into public.platform_settings(key,value,description) values
  ('api.compiled_financials_enabled','false'::jsonb,'Enable API redistribution of SFI-compiled company financial histories only after rights review.')
on conflict (key) do nothing;

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  label text not null check (char_length(btrim(label)) between 1 and 100),
  key_prefix text not null unique check (key_prefix ~ '^sfi_live_[A-Za-z0-9_-]{6,16}$'),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (cardinality(scopes) between 1 and 8 and scopes <@ array[
    'announcements.read', 'financials.read', 'economy.read', 'offers.read'
  ]::text[]),
  rate_limit_per_minute integer not null default 60 check (rate_limit_per_minute between 1 and 600),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);
create index if not exists api_keys_org_created_idx on public.api_keys(organisation_id, created_at desc);
alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;
grant select, insert, update on public.api_keys to service_role;

create table if not exists public.api_rate_windows (
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (api_key_id, window_start)
);
alter table public.api_rate_windows enable row level security;
revoke all on public.api_rate_windows from anon, authenticated;
grant select, insert, update on public.api_rate_windows to service_role;

create table if not exists public.api_usage_records (
  id bigint generated always as identity primary key,
  api_key_id uuid not null references public.api_keys(id) on delete restrict,
  endpoint text not null check (endpoint in ('announcements', 'financial-statements', 'economic-observations', 'public-offers')),
  http_status smallint not null check (http_status between 100 and 599),
  result_count integer not null default 0 check (result_count >= 0),
  duration_ms integer not null check (duration_ms >= 0),
  created_at timestamptz not null default now()
);
create index if not exists api_usage_key_created_idx on public.api_usage_records(api_key_id, created_at desc);
alter table public.api_usage_records enable row level security;
revoke all on public.api_usage_records from anon, authenticated;
grant select on public.api_usage_records to service_role;
create trigger api_usage_forbid_update before update on public.api_usage_records for each row execute function public.forbid_update();
create trigger api_usage_forbid_delete before delete on public.api_usage_records for each row execute function public.forbid_delete();

create or replace function public.create_api_key(
  target_organisation uuid, p_label text, p_key_prefix text, p_key_hash text,
  p_scopes text[], p_rate_limit integer default 60
)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare new_id uuid;
begin
  if auth.uid() is null or not public.has_organisation_role(target_organisation, array['owner', 'admin']) then
    raise exception 'Only an organisation owner or admin can create API keys' using errcode = '42501';
  end if;
  if not public.check_entitlement(auth.uid(), 'api_access') then
    raise exception 'API access is not included in this account' using errcode = '42501';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 100
     or p_key_prefix !~ '^sfi_live_[A-Za-z0-9_-]{6,16}$'
     or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_rate_limit not between 1 and 600
     or cardinality(p_scopes) not between 1 and 8
     or not (p_scopes <@ array['announcements.read','financials.read','economy.read','offers.read']::text[])
     or cardinality(p_scopes) <> (select count(distinct s) from unnest(p_scopes) as scopes(s)) then
    raise exception 'Invalid API key settings' using errcode = '22023';
  end if;
  insert into public.api_keys(organisation_id,label,key_prefix,key_hash,scopes,rate_limit_per_minute,created_by)
  values (target_organisation,btrim(p_label),p_key_prefix,p_key_hash,p_scopes,p_rate_limit,auth.uid()) returning id into new_id;
  insert into public.audit_logs(actor_user_id,action,details)
  values (auth.uid(),'api_key.created',jsonb_build_object('key_id',new_id,'organisation_id',target_organisation,'scopes',p_scopes));
  return new_id;
end;
$$;
revoke all on function public.create_api_key(uuid,text,text,text,text[],integer) from public, anon;
grant execute on function public.create_api_key(uuid,text,text,text,text[],integer) to authenticated;

create or replace function public.list_api_keys(target_organisation uuid)
returns table (id uuid,label text,key_prefix text,scopes text[],rate_limit_per_minute integer,created_at timestamptz,last_used_at timestamptz,revoked_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null or not public.is_organisation_member(target_organisation) then
    raise exception 'Not an organisation member' using errcode = '42501';
  end if;
  return query select k.id,k.label,k.key_prefix,k.scopes,k.rate_limit_per_minute,k.created_at,k.last_used_at,k.revoked_at
    from public.api_keys k where k.organisation_id = target_organisation order by k.created_at desc limit 100;
end;
$$;
revoke all on function public.list_api_keys(uuid) from public, anon;
grant execute on function public.list_api_keys(uuid) to authenticated;

create or replace function public.revoke_api_key(target_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare target_org uuid;
begin
  select organisation_id into target_org from public.api_keys where id = target_id for update;
  if target_org is null or not public.has_organisation_role(target_org,array['owner','admin']) then
    raise exception 'Only an organisation owner or admin can revoke this API key' using errcode = '42501';
  end if;
  update public.api_keys set revoked_at = coalesce(revoked_at,now()), revoked_by = coalesce(revoked_by,auth.uid()) where id = target_id;
  insert into public.audit_logs(actor_user_id,action,details)
  values(auth.uid(),'api_key.revoked',jsonb_build_object('key_id',target_id,'organisation_id',target_org));
end;
$$;
revoke all on function public.revoke_api_key(uuid) from public, anon;
grant execute on function public.revoke_api_key(uuid) to authenticated;

create or replace function public.api_key_has_scope(target_id uuid, required_scope text)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists(select 1 from public.api_keys k where k.id = target_id and k.revoked_at is null and required_scope = any(k.scopes));
$$;
revoke all on function public.api_key_has_scope(uuid,text) from public, anon, authenticated;
grant execute on function public.api_key_has_scope(uuid,text) to service_role;

create or replace function public.is_redistributable_source(target_source uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.source_records sr
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id
    where sr.id=target_source and lic.status='active' and lic.allows_redistribution
      and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
  );
$$;
revoke all on function public.is_redistributable_source(uuid) from public, anon, authenticated;
grant execute on function public.is_redistributable_source(uuid) to service_role;

-- Called only by the server-side service role. It atomically consumes one rate
-- slot per valid key request; the raw key is never stored or logged.
create or replace function public.authenticate_api_key(p_key_hash text, required_scope text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare k public.api_keys%rowtype; current_window timestamptz; used integer;
begin
  if p_key_hash !~ '^[0-9a-f]{64}$' or required_scope not in ('announcements.read','financials.read','economy.read','offers.read') then
    return jsonb_build_object('valid',false);
  end if;
  select * into k from public.api_keys where key_hash = p_key_hash for update;
  if not found or k.revoked_at is not null then return jsonb_build_object('valid',false); end if;
  current_window := date_trunc('minute',clock_timestamp());
  delete from public.api_rate_windows where api_key_id=k.id and window_start < current_window - interval '2 minutes';
  insert into public.api_rate_windows(api_key_id,window_start,request_count) values(k.id,current_window,1)
  on conflict(api_key_id,window_start) do update set request_count = public.api_rate_windows.request_count + 1
  returning request_count into used;
  update public.api_keys set last_used_at = now() where id = k.id;
  return jsonb_build_object(
    'valid',true,'api_key_id',k.id,'organisation_id',k.organisation_id,'scopes',k.scopes,
    'rate_limit_per_minute',k.rate_limit_per_minute,'rate_limited',used > k.rate_limit_per_minute,
    'authorized',required_scope = any(k.scopes),'remaining',greatest(k.rate_limit_per_minute-used,0)
  );
end;
$$;
revoke all on function public.authenticate_api_key(text,text) from public, anon, authenticated;
grant execute on function public.authenticate_api_key(text,text) to service_role;

create or replace function public.record_api_usage(p_key_id uuid,p_endpoint text,p_status smallint,p_count integer,p_duration integer)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_endpoint not in ('announcements','financial-statements','economic-observations','public-offers')
     or p_status not between 100 and 599 or p_count < 0 or p_duration < 0
     or not exists(select 1 from public.api_keys where id = p_key_id) then
    raise exception 'Invalid API usage record' using errcode = '22023';
  end if;
  insert into public.api_usage_records(api_key_id,endpoint,http_status,result_count,duration_ms)
  values(p_key_id,p_endpoint,p_status,p_count,p_duration);
end;
$$;
revoke all on function public.record_api_usage(uuid,text,smallint,integer,integer) from public, anon, authenticated;
grant execute on function public.record_api_usage(uuid,text,smallint,integer,integer) to service_role;

create or replace function public.api_read_announcements(p_key_id uuid,p_after timestamptz default null,p_after_id uuid default null,p_limit integer default 50)
returns table(id uuid,company_name text,headline text,summary text,category text,announced_at timestamptz,source_uri text,source_page integer,source_title text,retrieved_at timestamptz,licence_id uuid,cursor_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.api_key_has_scope(p_key_id,'announcements.read') then raise exception 'API scope denied' using errcode='42501'; end if;
  if p_limit not between 1 and 100 then raise exception 'Invalid page size' using errcode='22023'; end if;
  return query
  select a.id,c.name,a.headline,a.summary,a.category,a.announced_at,a.source_uri,sr.source_page,
         d.title,sr.retrieved_at,lic.id,a.published_at
    from public.announcements a
    left join public.companies c on c.id=a.company_id and c.review_status='approved'
    join public.documents d on d.id=a.document_id and d.review_status='approved' and d.licence_class <> 'unverified'
    join public.source_records sr on sr.id=a.source_record_id and sr.document_id=d.id
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id and lic.status='active'
      and lic.allows_redistribution and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
   where a.status='published' and (a.company_id is null or c.id is not null) and public.is_redistributable_source(a.source_record_id)
     and (p_after is null or (a.published_at,a.id)>(p_after,p_after_id))
   order by a.published_at,a.id limit p_limit+1;
end;
$$;
revoke all on function public.api_read_announcements(uuid,timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.api_read_announcements(uuid,timestamptz,uuid,integer) to service_role;

create or replace function public.api_read_financial_statements(p_key_id uuid,p_after timestamptz default null,p_after_id uuid default null,p_limit integer default 50)
returns table(id uuid,company_name text,statement_type text,period_type text,period_start date,period_end date,audited boolean,consolidated boolean,currency text,magnitude text,source_title text,source_uri text,source_page integer,retrieved_at timestamptz,verified_at timestamptz,licence_id uuid,figures jsonb,cursor_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.api_key_has_scope(p_key_id,'financials.read') then raise exception 'API scope denied' using errcode='42501'; end if;
  if not public.setting_bool('api.compiled_financials_enabled',false) then return; end if;
  if p_limit not between 1 and 100 then raise exception 'Invalid page size' using errcode='22023'; end if;
  return query
  select s.id,c.name,s.statement_type,s.period_type,s.period_start,s.period_end,s.audited,s.consolidated,
         s.currency,s.magnitude,d.title,coalesce(sr.source_uri,d.source_uri),sr.source_page,sr.retrieved_at,s.reviewed_at,lic.id,
         jsonb_agg(jsonb_build_object('line_item',l.line_item,'value_reported',l.value_reported,
           'reported_magnitude',l.reported_magnitude,'value_standardised',l.value_standardised,
           'reported_presentation',l.reported_presentation,'standardised_magnitude',s.magnitude,
           'source_page',l.source_page,'restated',l.as_restated) order by l.line_item),s.created_at
    from public.financial_statements s
    join public.companies c on c.id=s.company_id and c.review_status='approved'
    join public.documents d on d.id=s.document_id and d.review_status='approved' and d.licence_class <> 'unverified'
    join public.source_records sr on sr.id=s.source_record_id and sr.document_id=d.id
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id and lic.status='active'
      and lic.allows_redistribution and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
    join public.financial_statement_lines l on l.statement_id=s.id and l.value_reported is not null and l.source_page is not null
   where s.review_status='approved' and s.reviewed_at is not null and coalesce(sr.source_uri,d.source_uri) is not null
     and public.is_redistributable_source(s.source_record_id)
     and (p_after is null or (s.created_at,s.id)>(p_after,p_after_id))
   group by s.id,c.name,d.id,sr.id,lic.id
   order by s.created_at,s.id limit p_limit+1;
end;
$$;
revoke all on function public.api_read_financial_statements(uuid,timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.api_read_financial_statements(uuid,timestamptz,uuid,integer) to service_role;

create or replace function public.api_read_economic_observations(p_key_id uuid,p_after timestamptz default null,p_after_id bigint default null,p_limit integer default 50)
returns table(id bigint,series_id text,series_name text,period_start date,period_end date,value text,unit text,published_at timestamptz,source_uri text,source_page integer,source_title text,retrieved_at timestamptz,licence_id uuid,cursor_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.api_key_has_scope(p_key_id,'economy.read') then raise exception 'API scope denied' using errcode='42501'; end if;
  if p_limit not between 1 and 100 then raise exception 'Invalid page size' using errcode='22023'; end if;
  return query
  select o.id,o.series_id,e.name,o.period_start,o.period_end,o.value::text,e.unit,o.published_at,
         coalesce(sr.source_uri,d.source_uri),sr.source_page,coalesce(d.title,e.name),sr.retrieved_at,lic.id,sr.retrieved_at
    from public.economic_observations o join public.economic_series e on e.id=o.series_id
    join public.source_records sr on sr.id=o.source_record_id
    left join public.documents d on d.id=sr.document_id
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id and lic.status='active'
      and lic.allows_redistribution and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
   where o.review_status='approved' and public.is_redistributable_source(o.source_record_id)
     and coalesce(sr.source_uri,d.source_uri) is not null
     and (p_after is null or (sr.retrieved_at,o.id)>(p_after,p_after_id))
   order by sr.retrieved_at,o.id limit p_limit+1;
end;
$$;
revoke all on function public.api_read_economic_observations(uuid,timestamptz,bigint,integer) from public, anon, authenticated;
grant execute on function public.api_read_economic_observations(uuid,timestamptz,bigint,integer) to service_role;

create or replace function public.api_read_public_offers(p_key_id uuid,p_after timestamptz default null,p_after_id uuid default null,p_limit integer default 50)
returns table(id uuid,company_name text,offer_type text,security_type text,offer_name text,price_low numeric,price_high numeric,price_fixed numeric,price_currency text,units_offered bigint,document_title text,source_uri text,source_page integer,retrieved_at timestamptz,licence_id uuid,cursor_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.api_key_has_scope(p_key_id,'offers.read') then raise exception 'API scope denied' using errcode='42501'; end if;
  if p_limit not between 1 and 100 then raise exception 'Invalid page size' using errcode='22023'; end if;
  return query
  select o.id,c.name,o.offer_type,o.security_type,o.offer_name,o.price_low,o.price_high,o.price_fixed,
         o.price_currency,o.units_offered,d.title,d.source_uri,o.source_page,sr.retrieved_at,lic.id,o.created_at
    from public.public_offers o join public.companies c on c.id=o.company_id and c.review_status='approved'
    join public.documents d on d.id=o.document_id and d.review_status='approved' and d.licence_class <> 'unverified'
    join public.source_records sr on sr.id=o.source_record_id and sr.document_id=d.id
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id and lic.status='active'
      and lic.allows_redistribution and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
   where o.review_status='approved' and public.public_offer_is_published(o.id)
     and public.is_redistributable_source(o.source_record_id)
     and (p_after is null or (o.created_at,o.id)>(p_after,p_after_id))
   order by o.created_at,o.id limit p_limit+1;
end;
$$;
revoke all on function public.api_read_public_offers(uuid,timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.api_read_public_offers(uuid,timestamptz,uuid,integer) to service_role;
