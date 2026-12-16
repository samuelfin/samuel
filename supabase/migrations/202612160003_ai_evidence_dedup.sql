-- Fix: company_roles evidence subquery joined source_records on document_id,
-- producing duplicate rows when a document has multiple source records.
-- Also escape underscores in ILIKE patterns so they are matched literally.

create or replace function public.ai_retrieve_evidence(
  search_terms text[],
  result_limit integer default 12
)
returns table (
  evidence_type text,
  evidence_id uuid,
  source_record_id uuid,
  document_id uuid,
  page integer,
  title text,
  excerpt text,
  source_uri text,
  period_start date,
  period_end date,
  retrieved_at timestamptz,
  licence_id uuid,
  licence_status text,
  licence_allows_ai_processing boolean,
  verified_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not public.check_entitlement(auth.uid(), 'ai_assistant') then
    raise exception 'AI assistant is not available to this account' using errcode = '42501';
  end if;
  if search_terms is null or cardinality(search_terms) = 0 or cardinality(search_terms) > 12
     or exists (select 1 from unnest(search_terms) t where char_length(t) < 2 or char_length(t) > 80 or t !~ '^[[:alnum:]_-]+$') then
    raise exception 'Invalid retrieval terms' using errcode = '22023';
  end if;

  return query
  with evidence as (
    select 'financial_statement'::text as kind, s.id as eid, s.source_record_id as srid,
           s.document_id as did, l.source_page as pg,
           c.name || ' — ' || replace(l.line_item, '_', ' ') as label,
           'Issuer-reported line item. Original: ' || l.value_reported::text || ' ' || coalesce(l.reported_magnitude, 'units') ||
             '; standardized: ' || l.value_standardised::text || ' ' || s.currency || ' absolute units; period ending ' ||
             s.period_end::text || ' (' || s.period_type || ' ' || s.statement_type || ', ' ||
             case when s.audited then 'audited' else 'unaudited' end || ', ' ||
             case when s.consolidated then 'consolidated' else 'company-only' end ||
             case when l.as_restated then ', restated' else '' end || ').' as body,
           d.source_uri as uri, s.period_start as pstart, s.period_end as pend, sr.retrieved_at as fetched,
           lic.id as lid, lic.status as lstatus, lic.allows_ai_processing as ai_ok, s.reviewed_at as verified
      from public.financial_statements s
      join public.financial_statement_lines l on l.statement_id = s.id
      join public.companies c on c.id = s.company_id and c.review_status = 'approved'
      join public.documents d on d.id = s.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      join public.source_records sr on sr.id = s.source_record_id and sr.document_id = s.document_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where s.review_status = 'approved' and s.reviewed_at is not null
       and l.value_reported is not null and l.source_page is not null
       and exists (select 1 from unnest(search_terms) t where c.name ilike '%' || replace(t, '_', '\_') || '%' or l.line_item ilike '%' || replace(t, '_', '\_') || '%')
    union all
    select 'announcement'::text, a.id, a.source_record_id, a.document_id, null::integer,
           a.headline, coalesce(a.summary, a.headline), a.source_uri, null::date, null::date, sr.retrieved_at,
           lic.id, lic.status, lic.allows_ai_processing, d.reviewed_at
      from public.announcements a
      join public.documents d on d.id = a.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      join public.source_records sr on sr.id = a.source_record_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where a.status = 'published'
       and exists (select 1 from unnest(search_terms) t where a.headline ilike '%' || replace(t, '_', '\_') || '%' or coalesce(a.summary, '') ilike '%' || replace(t, '_', '\_') || '%')
    union all
    -- Fix: use LATERAL to pick exactly one source_record per document,
    -- since company_roles has document_id but no source_record_id.
    select 'document'::text, r.id, one_sr.id, d.id, r.source_page,
           p.full_name || ' — ' || coalesce(r.role_title, rc.name),
           coalesce(r.role_title, rc.name) || ' at ' || c.name || ' from ' || r.valid_from::text ||
             coalesce(' to ' || r.valid_to::text, ' (current end date not recorded)') || '.',
           d.source_uri, r.valid_from, r.valid_to, one_sr.retrieved_at, one_sr.lid, one_sr.lstatus, one_sr.ai_ok, r.reviewed_at
      from public.company_roles r
      join public.people p on p.id = r.person_id and p.review_status = 'approved'
      join public.companies c on c.id = r.company_id and c.review_status = 'approved'
      join public.person_role_catalogue rc on rc.id = r.role_code
      join public.documents d on d.id = r.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      cross join lateral (
        select sr.id, sr.retrieved_at, lic.id as lid, lic.status as lstatus, lic.allows_ai_processing as ai_ok
          from public.source_records sr
          join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
          join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
            and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
            and (lic.valid_to is null or lic.valid_to >= current_date)
         where sr.document_id = d.id
         order by sr.retrieved_at desc
         limit 1
      ) one_sr
     where r.review_status = 'approved' and r.withdrawn_at is null
       and public.company_role_is_published(r.id)
       and exists (select 1 from unnest(search_terms) t where p.full_name ilike '%' || replace(t, '_', '\_') || '%' or c.name ilike '%' || replace(t, '_', '\_') || '%' or coalesce(r.role_title, rc.name) ilike '%' || replace(t, '_', '\_') || '%')
    union all
    select 'document'::text, o.id, o.source_record_id, o.document_id, o.source_page,
           c.name || ' — ' || o.offer_name,
           'Structured offer-register fields only; this is not the complete prospectus text: ' ||
             jsonb_strip_nulls(jsonb_build_object(
               'offer_type', o.offer_type, 'security_type', o.security_type,
               'price_low', o.price_low, 'price_high', o.price_high, 'price_fixed', o.price_fixed,
               'price_currency', o.price_currency, 'units_offered', o.units_offered,
               'minimum_application_units', o.min_application_units,
               'minimum_application_value', o.min_application_value,
               'expected_proceeds_low', o.expected_proceeds_low,
               'expected_proceeds_high', o.expected_proceeds_high,
               'proceeds_currency', o.proceeds_currency, 'note', o.note
             ))::text,
           d.source_uri, null::date, null::date, sr.retrieved_at, lic.id, lic.status, lic.allows_ai_processing, o.reviewed_at
      from public.public_offers o
      join public.companies c on c.id = o.company_id and c.review_status = 'approved'
      join public.documents d on d.id = o.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      join public.source_records sr on sr.id = o.source_record_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where o.review_status = 'approved' and o.withdrawn_at is null
       and public.public_offer_is_published(o.id)
       and exists (select 1 from unnest(search_terms) t where c.name ilike '%' || replace(t, '_', '\_') || '%' or o.offer_name ilike '%' || replace(t, '_', '\_') || '%')
  )
  select kind, eid, srid, did, pg, label, body, uri, pstart, pend, fetched, lid, lstatus, ai_ok, verified
    from evidence
   order by verified desc nulls last
   limit result_limit + 1;
end;
$$;
