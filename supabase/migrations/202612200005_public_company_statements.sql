-- Display-only projection. No grants on statement, line or verification tables.
create function public.public_company_statements(p_company uuid)
returns setof jsonb language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'id', s.id, 'kind', s.statement_type, 'period', s.period_type,
    'start', s.period_start, 'end', s.period_end, 'currency', s.currency,
    'audited', s.audited, 'group', s.consolidated, 'verified', s.reviewed_at,
    'restatement', s.restatement_kind, 'correction', s.correction_reason,
    'title', d.title, 'url', d.source_uri, 'retrieved', r.retrieved_at,
    'licence', d.licence_class, 'assisted', s.ai_assisted,
    'verifier', (select v.verifier_kind from public.statement_verifications v
                 where v.statement_id=s.id order by v.created_at desc, v.id desc limit 1),
    'lines', figures.items
  )
  from public.financial_statements s
  join public.documents d on d.id=s.document_id
  join public.source_records r on r.id=s.source_record_id and r.document_id=d.id
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'label', c.label, 'unit', c.unit_label, 'type', c.unit_kind,
      'reported', l.value_reported::text, 'standard', l.value_standardised::text,
      'magnitude', l.reported_magnitude, 'page', l.source_page,
      'restated', l.as_restated, 'assisted', l.ai_assisted
    ) order by l.source_page, c.label) items
    from public.financial_statement_lines l
    join public.statement_line_catalogue c on c.line_item=l.line_item
    where l.statement_id=s.id and l.source_page>0 and l.value_reported is not null
      and l.value_standardised is not null
      and (l.reported_magnitude is not null or c.unit_kind not in ('currency','currency_per_unit'))
  ) figures
  where s.company_id=p_company and public.statement_is_published(s.id)
    and s.reviewed_at is not null and figures.items is not null
    and d.review_status='approved' and d.licence_class<>'unverified'
    and d.source_uri ~ '^https?://' and r.retrieved_at is not null
  order by s.period_end desc, s.statement_type, s.id;
$$;
revoke all on function public.public_company_statements(uuid) from public;
grant execute on function public.public_company_statements(uuid) to anon, authenticated;
