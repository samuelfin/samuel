-- Samuel Vault — Stage E: per-source collectors feeding the Vault.
--
-- 1. New sector tags always start pending (rule 11). Stage A guarded UPDATE and
--    DELETE but not INSERT, so a direct insert could create an approved tag.
-- 2. The rule-based auto-tagger (Stage A, step 1) as a database function. It
--    writes pending tags only; a person approves them in Vault · Sector review.
-- 3. A per-source rights switch, collector.<provider>.rights_approved, default
--    off. A batch needs the switch AND an active licence that allows collection.
-- 4. OPEC and EIA report documents join the Phase 7 document collector. OPEC
--    documents are recorded as licence_class 'unverified' until reuse terms are
--    confirmed, so they cannot display (rule 8).

-- ---------------------------------------------------------------------------
-- 1. New sector tags start pending
-- ---------------------------------------------------------------------------

create or replace function public.guard_sector_tag_insert()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  -- Series tags have no review function yet; a privileged operator may record
  -- one by hand. A system (classifier) tag must always start pending.
  if tg_table_name = 'series_sector_tags' and new.tagged_by_system is null then
    return new;
  end if;
  if new.review_status <> 'pending'
     or new.reviewed_by is not null
     or new.reviewed_at is not null
     or new.self_reviewed
     or new.withdrawal_reason is not null then
    raise exception 'A new sector tag starts pending; approval goes through review (rule 11)'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists sector_tag_insert_guard on public.document_sector_tags;
create trigger sector_tag_insert_guard
  before insert on public.document_sector_tags
  for each row execute function public.guard_sector_tag_insert();

drop trigger if exists series_sector_tag_insert_guard on public.series_sector_tags;
create trigger series_sector_tag_insert_guard
  before insert on public.series_sector_tags
  for each row execute function public.guard_sector_tag_insert();

-- The worker writes tags only through the auto-tagger below, never directly.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'sfi_collector') then
    revoke insert on public.document_sector_tags from sfi_collector;
    revoke insert on public.series_sector_tags from sfi_collector;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Rule-based auto-tagger (no AI)
-- ---------------------------------------------------------------------------

-- Source rules match the document's provider; keyword rules match whole words
-- in the title and the latest successful extraction. A sector that already has a
-- tag on the document (pending, approved, rejected or withdrawn) is skipped, so a
-- rejected tag is never re-proposed.
create or replace function public.apply_sector_rules(p_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  doc record;
  body text;
  extracted jsonb;
  rule record;
  matched boolean;
  added integer := 0;
  row_count_now integer;
begin
  select d.id, d.provider_id, d.title into doc from public.documents d where d.id = p_document_id;
  if doc.id is null then
    raise exception 'No such document' using errcode = '23503';
  end if;

  select e.output into extracted
    from public.document_extractions e
   where e.document_id = doc.id and e.status = 'succeeded'
   order by e.created_at desc
   limit 1;

  body := coalesce(doc.title, '');
  if extracted is not null and jsonb_typeof(extracted -> 'pages') = 'array' then
    body := body || ' ' || coalesce((
      select string_agg(page ->> 'text', ' ')
        from jsonb_array_elements(extracted -> 'pages') page
       where jsonb_typeof(page) = 'object'
    ), '');
  elsif extracted is not null and jsonb_typeof(extracted -> 'rows') = 'array' then
    body := body || ' ' || coalesce((
      select string_agg(cell, ' ')
        from jsonb_array_elements(extracted -> 'rows') r,
             lateral jsonb_array_elements_text(case when jsonb_typeof(r) = 'array' then r else '[]'::jsonb end) cell
    ), '');
  end if;
  body := lower(left(body, 250000));

  for rule in
    select r.rule_type, lower(btrim(r.match_pattern)) as pattern, r.sector_id, r.sub_sector_id
      from public.sector_classification_rules r
     where r.is_active
     order by r.priority, r.id
  loop
    if rule.rule_type = 'source' then
      matched := lower(doc.provider_id) = rule.pattern;
    else
      -- Word boundaries only on edges that are word characters, so a rule
      -- such as 'c++' or 'r&d' can still match.
      matched := body ~ (
        case when rule.pattern ~ '^\w' then '\m' else '' end
        || regexp_replace(rule.pattern, '([.^$|?*+()\[\]{}\\])', '\\\1', 'g')
        || case when rule.pattern ~ '\w$' then '\M' else '' end
      );
    end if;
    continue when not matched;

    insert into public.document_sector_tags (document_id, sector_id, sub_sector_id, tagged_by_system, tag_basis)
    select doc.id, rule.sector_id, rule.sub_sector_id, 'rule_classifier',
           left(format('%s rule matched: %s', initcap(rule.rule_type), rule.pattern), 500)
     where not exists (
       select 1 from public.document_sector_tags t
        where t.document_id = doc.id and t.sector_id = rule.sector_id
     )
    on conflict do nothing;
    get diagnostics row_count_now = row_count;
    added := added + row_count_now;
  end loop;

  return added;
end;
$$;

revoke all on function public.apply_sector_rules(uuid) from public, anon, authenticated, service_role;

-- Staff entry point (document desk uploads). Like review_sector_tag it trusts
-- p_actor, so only the service role may call it, after the server has verified
-- the staff session.
create or replace function public.run_sector_auto_tagger(p_actor uuid, p_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
     and not exists (select 1 from public.platform_staff where user_id = p_actor) then
    raise exception 'Staff role required' using errcode = '42501';
  end if;
  return public.apply_sector_rules(p_document_id);
end;
$$;

revoke all on function public.run_sector_auto_tagger(uuid, uuid) from public, anon, authenticated;
grant execute on function public.run_sector_auto_tagger(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Providers, datasets and per-source rights switches (all off)
-- ---------------------------------------------------------------------------

insert into public.data_providers (id, name, short_name, website, access_model, rights_status) values
  ('opec', 'Organization of the Petroleum Exporting Countries', 'OPEC', 'https://www.opec.org/', 'official_publications', 'terms_unconfirmed')
on conflict (id) do nothing;

insert into public.datasets (id, provider_id, description, frequency) values
  ('opec.publications', 'opec', 'OPEC reports discovered by the collector; inactive pending reuse terms', 'per_event'),
  ('eia.publications', 'eia', 'EIA reports discovered by the collector', 'per_event')
on conflict (id) do nothing;

insert into public.platform_settings (key, value, description) values
  ('collector.cbn.rights_approved', 'false'::jsonb, 'Set true only after the CBN collection-rights decision is recorded. The collector also needs an active licence that allows collection.'),
  ('collector.nbs.rights_approved', 'false'::jsonb, 'Set true only after NBS written reuse permission is on file. The collector also needs an active licence that allows collection.'),
  ('collector.issuer_ir.rights_approved', 'false'::jsonb, 'Set true only after issuer-domain rights reviews are recorded. The collector also needs an active licence that allows collection.'),
  ('collector.ngx.rights_approved', 'false'::jsonb, 'Set true only after the NGX document-detection rights review. Prices stay behind a signed licence (rule 8).'),
  ('collector.opec.rights_approved', 'false'::jsonb, 'Set true only after OPEC confirms reuse terms in writing. The collector also needs an active licence that allows collection.'),
  ('collector.eia.rights_approved', 'false'::jsonb, 'Set true only after the EIA report collection decision is recorded. The collector also needs an active licence that allows collection.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Collector functions: new sources, rights switch, auto-tagging
-- ---------------------------------------------------------------------------

create or replace function public.collector_source_allowed(p_provider_id text, p_dataset_id text)
returns boolean language sql immutable set search_path = pg_catalog, public as $$
  select coalesce((p_provider_id, p_dataset_id) in (
    ('cbn', 'cbn.publications'), ('nbs', 'nbs.publications'),
    ('issuer_ir', 'issuer_ir.documents'), ('issuer_ir', 'companies.documents'),
    ('issuer_ir', 'companies.financials'), ('ngx', 'ngx.documents'),
    ('opec', 'opec.publications'), ('eia', 'eia.publications')
  ), false)
$$;

revoke all on function public.collector_source_allowed(text, text) from public, anon, authenticated, service_role;

-- True only when the per-source switch is on AND an active licence allows
-- collection. The worker checks this before it fetches anything.
create or replace function public.collector_source_enabled(p_provider_id text)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(p_provider_id ~ '^[a-z][a-z0-9_]{1,30}$', false)
     and public.setting_bool('collector.' || p_provider_id || '.rights_approved', false)
     and exists (
       select 1 from public.data_licences licence
        where licence.provider_id = p_provider_id
          and licence.status = 'active'
          and licence.allows_collection
          and (licence.valid_from is null or licence.valid_from <= current_date)
          and (licence.valid_to is null or licence.valid_to >= current_date)
     )
$$;

revoke all on function public.collector_source_enabled(text) from public, anon, authenticated, service_role;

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
  doc_kind text;
  mime text;
  byte_count bigint;
  payload jsonb;
begin
  if p_provider_id is null or p_dataset_id is null or not public.collector_source_allowed(p_provider_id, p_dataset_id) then
    raise exception 'Provider and dataset are not enabled for document collection' using errcode = '42501';
  end if;
  if p_trigger not in ('scheduled', 'manual', 'backfill') then
    raise exception 'Invalid collector trigger' using errcode = '23514';
  end if;
  if not public.setting_bool('collector.' || p_provider_id || '.rights_approved', false) then
    raise exception 'Collection rights are not approved for this source' using errcode = '42501';
  end if;
  if not public.collector_source_enabled(p_provider_id) then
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
       or (p_provider_id = 'nbs' and item_uri !~ '^https://([a-z0-9-]+\.)*nigerianstat\.gov\.ng(/|$)')
       or (p_provider_id = 'opec' and item_uri !~ '^https://([a-z0-9-]+\.)*opec\.org(/|$)')
       or (p_provider_id = 'eia' and item_uri !~ '^https://([a-z0-9-]+\.)*eia\.gov(/|$)') then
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
                   when p_provider_id in ('ngx', 'opec') then 'unverified' else 'public_official' end)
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
      -- Pending sector tags for the Vault review queue (rule 11).
      perform public.apply_sector_rules(doc_id);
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

create or replace function public.record_collector_failure(
  p_provider_id text, p_dataset_id text, p_trigger text, p_error_code text
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare failed_job uuid;
begin
  if not public.collector_source_allowed(p_provider_id, p_dataset_id) then
    raise exception 'Provider and dataset are not enabled for collection' using errcode = '42501';
  end if;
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

create or replace function public.collector_existing_document_path(
  p_provider_id text, p_dataset_id text, p_sha256 text
)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare stored_path text;
begin
  if p_provider_id is null or p_dataset_id is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or not public.collector_source_allowed(p_provider_id, p_dataset_id) then
    raise exception 'Invalid collector document lookup' using errcode = '42501';
  end if;
  if not public.collector_source_enabled(p_provider_id) then
    raise exception 'No active collection permission is recorded for this provider' using errcode = '42501';
  end if;
  select d.storage_path into stored_path from public.documents d where d.sha256 = p_sha256;
  return stored_path;
end;
$$;

revoke all on function public.record_collector_batch(text,text,jsonb,text) from public, anon, authenticated, service_role;
revoke all on function public.record_collector_failure(text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.collector_existing_document_path(text,text,text) from public, anon, authenticated, service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'sfi_collector') then
    grant execute on function public.record_collector_batch(text,text,jsonb,text) to sfi_collector;
    grant execute on function public.record_collector_failure(text,text,text,text) to sfi_collector;
    grant execute on function public.collector_existing_document_path(text,text,text) to sfi_collector;
    grant execute on function public.collector_source_enabled(text) to sfi_collector;
  end if;
end $$;
