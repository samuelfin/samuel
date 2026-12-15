-- Phase 7 collector boundary. The worker receives EXECUTE on one SECURITY DEFINER
-- function; it receives no direct table privileges and cannot review/publish rows.
insert into public.datasets (id, provider_id, description, frequency) values
  ('cbn.publications', 'cbn', 'CBN official publications discovered by the collector', 'per_event'),
  ('nbs.publications', 'nbs', 'NBS official publications discovered by the collector', 'per_event'),
  ('issuer_ir.documents', 'issuer_ir', 'Issuer documents discovered by the collector', 'per_event'),
  ('ngx.documents', 'ngx', 'NGX source documents discovered by the collector; inactive pending rights', 'per_event')
on conflict (id) do nothing;

-- Collection permission is separate from display permission: downloads remain
-- private and pending, but even private copying requires recorded rights.
alter table public.data_licences
  add column if not exists allows_collection boolean not null default false;

-- A dedicated Auth identity is used only for the S3 session token. Its Storage
-- JWT is limited by this registry and the pending-prefix policies below.
create table if not exists public.collector_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users(id)
);
alter table public.collector_identities enable row level security;
revoke all on public.collector_identities from anon, authenticated, service_role;

create or replace function public.is_sfi_collector_identity()
returns boolean language sql stable security definer
set search_path = pg_catalog, public, auth as $$
  select exists (select 1 from public.collector_identities where user_id = auth.uid())
$$;
revoke all on function public.is_sfi_collector_identity() from public;
grant execute on function public.is_sfi_collector_identity() to anon, authenticated;

-- Keep the existing deny-by-default storage rule for all reads/updates/deletes.
-- Its INSERT check has one narrow exception for the dedicated collector identity.
drop policy if exists "Source documents are server-side only" on storage.objects;
create policy "Source documents are server-side only" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'source-documents')
  with check (
    bucket_id <> 'source-documents'
    or (bucket_id = 'source-documents'
        and name like 'collector-pending/%'
        and public.is_sfi_collector_identity())
  );
drop policy if exists "Collector may upload pending source documents" on storage.objects;
create policy "Collector may upload pending source documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'source-documents'
    and name ~ '^collector-pending/[0-9a-f]{64}$'
    and public.is_sfi_collector_identity()
  );

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'sfi_collector') then
    create role sfi_collector nologin;
  end if;
end $$;

create or replace function public.record_collector_batch(
  p_provider_id text,
  p_dataset_id text,
  p_items jsonb,
  p_trigger text default 'scheduled'
)
returns table(job_id uuid, records_inserted integer, records_duplicate integer)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_job uuid;
  item jsonb;
  quality jsonb;
  source_id uuid;
  doc_id uuid;
  inserted_count integer := 0;
  duplicate_count integer := 0;
  quarantined_count integer := 0;
  item_quarantined boolean;
  item_hash text;
  item_uri text;
  item_title text;
  rights_ok boolean;
  doc_kind text;
  mime text;
  byte_count bigint;
  payload jsonb;
begin
  if p_provider_id is null or p_dataset_id is null or (p_provider_id, p_dataset_id) not in (
    ('cbn', 'cbn.publications'), ('nbs', 'nbs.publications'),
    ('issuer_ir', 'issuer_ir.documents'), ('issuer_ir', 'companies.documents'),
    ('issuer_ir', 'companies.financials'), ('ngx', 'ngx.documents')
  ) then
    raise exception 'Provider and dataset are not enabled for document collection' using errcode = '42501';
  end if;
  if p_trigger not in ('scheduled', 'manual', 'backfill') then
    raise exception 'Invalid collector trigger' using errcode = '23514';
  end if;
  select exists (
    select 1 from public.data_licences licence
    where licence.provider_id = p_provider_id
      and licence.status = 'active'
      and licence.allows_collection
      and (licence.valid_from is null or licence.valid_from <= current_date)
      and (licence.valid_to is null or licence.valid_to >= current_date)
  ) into rights_ok;
  if not rights_ok then
    raise exception 'No active collection permission is recorded for this provider' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 25 or octet_length(p_items::text) > 12582912 then
    raise exception 'Collector batch must contain at most 25 items and be no larger than 12 MiB' using errcode = '23514';
  end if;

  insert into public.ingestion_jobs(dataset_id, trigger, status, parameters, records_received, started_at)
  values (p_dataset_id, p_trigger, 'running', jsonb_build_object('provider_id', p_provider_id), jsonb_array_length(p_items), now())
  returning id into new_job;

  for item in select value from jsonb_array_elements(p_items) loop
    item_uri := item->>'source_uri';
    item_hash := item->>'content_sha256';
    if item_uri is null or item_hash is null or item_uri !~ '^https://' or item_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'Collector item requires an HTTPS source and SHA-256 checksum' using errcode = '23514';
    end if;
    if (p_provider_id = 'cbn' and item_uri !~ '^https://([a-z0-9-]+\.)*cbn\.gov\.ng(/|$)')
       or (p_provider_id = 'nbs' and item_uri !~ '^https://([a-z0-9-]+\.)*nigerianstat\.gov\.ng(/|$)') then
      raise exception 'Document source host does not match provider' using errcode = '23514';
    end if;
    if p_provider_id = 'ngx' and item_uri !~ '^https://([a-z0-9-]+\.)*ngxgroup\.com(/|$)' then
      raise exception 'NGX document source host does not match provider' using errcode = '23514';
    end if;

    item_title := left(btrim(coalesce(item->>'title', '')), 300);
    if item_title = '' then raise exception 'Collector item title is required' using errcode = '23514'; end if;
    payload := coalesce(item->'metadata', '{}'::jsonb);
    if jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 16384 then
      raise exception 'Collector metadata must be an object no larger than 16 KiB' using errcode = '23514';
    end if;

    doc_id := null;
    if item ? 'document' then
      doc_kind := item#>>'{document,kind}';
      mime := item#>>'{document,mime_type}';
      byte_count := nullif(item#>>'{document,size_bytes}', '')::bigint;
      if coalesce(item#>>'{document,storage_path}','') !~ '^collector-pending/[0-9a-f]{64}$' then
        raise exception 'Document must be stored in the private pending prefix' using errcode = '23514';
      end if;
      if doc_kind not in ('annual_report','interim_report','financial_statements','presentation','announcement','regulatory_filing','statistical_release','auction_result','circular','other')
         or mime not in ('application/pdf','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel')
         or byte_count is null or byte_count < 1 or byte_count > 52428800 then
        raise exception 'Unsupported or oversized document metadata' using errcode = '23514';
      end if;
      insert into public.documents(provider_id, kind, title, published_at, source_uri, storage_path, sha256, mime_type, size_bytes, licence_class)
      values (p_provider_id, doc_kind, item_title, nullif(item->>'published_at','')::timestamptz, item_uri,
              nullif(item#>>'{document,storage_path}',''), item_hash, mime, byte_count,
              case when p_provider_id = 'issuer_ir' then 'issuer_document'
                   when p_provider_id = 'ngx' then 'unverified' else 'public_official' end)
      on conflict (sha256) do nothing returning id into doc_id;
      if doc_id is null then select id into doc_id from public.documents where sha256 = item_hash; end if;
    end if;

    insert into public.source_records(dataset_id, job_id, document_id, provider_record_id, source_uri, retrieved_at, published_at, content_sha256, payload)
    values (p_dataset_id, new_job, doc_id, nullif(left(item->>'provider_record_id', 200), ''), item_uri,
            coalesce(nullif(item->>'retrieved_at','')::timestamptz, now()), nullif(item->>'published_at','')::timestamptz,
            item_hash, payload)
    on conflict (dataset_id, content_sha256) do nothing returning id into source_id;

    if source_id is null then
      duplicate_count := duplicate_count + 1;
      continue;
    end if;
    inserted_count := inserted_count + 1;
    item_quarantined := false;
    if doc_id is not null then
      if item ? 'extraction' then
        if coalesce(item#>>'{extraction,status}','') not in ('succeeded','failed')
           or octet_length(coalesce(item#>'{extraction,output}','{}'::jsonb)::text) > 262144 then
          raise exception 'Extraction candidate is invalid or exceeds 256 KiB' using errcode = '23514';
        end if;
        insert into public.document_extractions(document_id, extractor, extractor_version, status, output, error_message, finished_at)
        values (doc_id, 'sfi-collector-pdf-csv', '1', item#>>'{extraction,status}', item#>'{extraction,output}',
                left(item#>>'{extraction,error_message}',200), now());
      else
        insert into public.document_extractions(document_id, extractor, extractor_version, status)
        values (doc_id, 'sfi-collector-classifier', '1', 'queued');
      end if;
    end if;
    for quality in select value from jsonb_array_elements(coalesce(item->'quality_checks','[]'::jsonb)) loop
      if quality->>'outcome' not in ('pass','warn','fail') then raise exception 'Invalid quality check outcome' using errcode = '23514'; end if;
      if quality->>'outcome' = 'fail' then item_quarantined := true; end if;
      insert into public.data_quality_checks(job_id, source_record_id, check_name, outcome, detail)
      values (new_job, source_id, left(coalesce(nullif(quality->>'name',''),'collector_check'),80), quality->>'outcome', coalesce(quality->'detail','{}'::jsonb));
    end loop;
    if item_quarantined then quarantined_count := quarantined_count + 1; end if;
  end loop;

  update public.ingestion_jobs set status = case when quarantined_count > 0 then 'partially_succeeded' else 'succeeded' end,
    records_accepted = inserted_count - quarantined_count, records_quarantined = quarantined_count,
    records_duplicate = duplicate_count, finished_at = now() where id = new_job;
  return query select new_job, inserted_count, duplicate_count;
end;
$$;

-- Record failures that occur before a batch can be submitted. Only a short,
-- sanitized error class is accepted; no scraped text, secrets, or URLs are logged.
create or replace function public.record_collector_failure(
  p_provider_id text, p_dataset_id text, p_trigger text, p_error_code text
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare failed_job uuid;
begin
  if (p_provider_id, p_dataset_id) not in (
    ('cbn', 'cbn.publications'), ('nbs', 'nbs.publications'),
    ('issuer_ir', 'issuer_ir.documents'), ('issuer_ir', 'companies.documents'),
    ('issuer_ir', 'companies.financials'), ('ngx', 'ngx.documents')
  ) then raise exception 'Provider and dataset are not enabled for collection' using errcode = '42501'; end if;
  if p_trigger not in ('scheduled','manual','backfill')
     or p_error_code !~ '^[A-Za-z0-9_.-]{1,80}$' then
    raise exception 'Invalid sanitized collector failure record' using errcode = '23514';
  end if;
  insert into public.ingestion_jobs(dataset_id, trigger, status, parameters, error_message, started_at, finished_at)
  values (p_dataset_id, p_trigger, 'failed', jsonb_build_object('provider_id', p_provider_id), p_error_code, now(), now())
  returning id into failed_job;
  return failed_job;
end;
$$;

-- Read-only duplicate lookup: lets a repeat run reuse the database's recorded
-- object key instead of trying to overwrite an immutable S3 object.
create or replace function public.collector_existing_document_path(
  p_provider_id text, p_dataset_id text, p_sha256 text
)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare allowed_source boolean; stored_path text;
begin
  if p_provider_id is null or p_dataset_id is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or (p_provider_id, p_dataset_id) not in (
       ('cbn', 'cbn.publications'), ('nbs', 'nbs.publications'),
       ('issuer_ir', 'issuer_ir.documents'), ('issuer_ir', 'companies.documents'),
       ('issuer_ir', 'companies.financials'), ('ngx', 'ngx.documents')
     ) then
    raise exception 'Invalid collector document lookup' using errcode = '42501';
  end if;
  select exists (
    select 1 from public.data_licences licence
    where licence.provider_id = p_provider_id
      and licence.status = 'active'
      and licence.allows_collection
      and (licence.valid_from is null or licence.valid_from <= current_date)
      and (licence.valid_to is null or licence.valid_to >= current_date)
  ) into allowed_source;
  if not allowed_source then
    raise exception 'No active collection permission is recorded for this provider' using errcode = '42501';
  end if;
  select d.storage_path into stored_path from public.documents d where d.sha256 = p_sha256;
  return stored_path;
end;
$$;

revoke all on function public.record_collector_batch(text,text,jsonb,text) from public, anon, authenticated, service_role;
revoke all on function public.record_collector_failure(text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.collector_existing_document_path(text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.record_collector_batch(text,text,jsonb,text) to sfi_collector;
grant execute on function public.record_collector_failure(text,text,text,text) to sfi_collector;
grant execute on function public.collector_existing_document_path(text,text,text) to sfi_collector;
revoke all on public.data_providers, public.datasets, public.data_licences, public.documents,
  public.document_extractions, public.ingestion_jobs, public.source_records, public.data_quality_checks,
  public.economic_observations, public.financial_statements from sfi_collector;
