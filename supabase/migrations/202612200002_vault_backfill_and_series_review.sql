-- Samuel Vault: classify what is already in the database, and review series tags.
--
-- 1. Issuer rule. A document filed by an approved company is proposed for that
--    company's recorded sector. Every document loaded before the Vault is an
--    issuer report, and none matched a source or keyword rule, so the queue was
--    empty. The tag is pending; a reviewer still decides (rule 11).
-- 2. Rules say whether they apply to documents, series or both. The NBS source
--    rule stays documents-only: NBS publishes GDP, unemployment and trade
--    series that are not agriculture. NUPRC (the upstream petroleum regulator)
--    becomes an oil-and-gas source rule.
-- 3. A rule-based series tagger, matching source rules on the series provider
--    and keyword rules on its name and definition. Pending only.
-- 4. review_series_sector_tag: the same decisions and guards as
--    review_sector_tag (pending -> approved | rejected | withdrawn,
--    approved -> withdrawn with a reason, original approval kept in audit_logs).
-- 5. run_sector_backfill: a staff entry point that re-runs both taggers over
--    every document and series. Rejected sectors are never re-proposed.
-- 6. Run both taggers once now over existing records.

-- ---------------------------------------------------------------------------
-- 2. Rule scope
-- ---------------------------------------------------------------------------

alter table public.sector_classification_rules
  add column if not exists applies_to text not null default 'both'
  check (applies_to in ('documents', 'series', 'both'));

update public.sector_classification_rules
   set applies_to = 'documents'
 where rule_type = 'source' and lower(match_pattern) = 'nbs';

insert into public.sector_classification_rules (rule_type, match_pattern, sector_id, priority, applies_to)
select 'source', 'nuprc', 'oil_and_gas', 10, 'both'
 where not exists (
   select 1 from public.sector_classification_rules
    where rule_type = 'source' and lower(match_pattern) = 'nuprc'
 );

-- ---------------------------------------------------------------------------
-- 1. Document tagger with the issuer rule
-- ---------------------------------------------------------------------------

create or replace function public.apply_sector_rules(p_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  doc record;
  issuer record;
  body text;
  extracted jsonb;
  rule record;
  matched boolean;
  added integer := 0;
  row_count_now integer;
begin
  select d.id, d.provider_id, d.title, d.company_id into doc from public.documents d where d.id = p_document_id;
  if doc.id is null then
    raise exception 'No such document' using errcode = '23503';
  end if;

  -- Issuer rule: the filing company's recorded sector, if the company is approved.
  if doc.company_id is not null then
    select c.name, c.sector_id into issuer
      from public.companies c
     where c.id = doc.company_id and c.review_status = 'approved' and c.sector_id is not null;
    if issuer.sector_id is not null then
      insert into public.document_sector_tags (document_id, sector_id, tagged_by_system, tag_basis)
      select doc.id, issuer.sector_id, 'rule_classifier',
             left(format('Issuer rule: filed by %s, recorded in this sector', issuer.name), 500)
       where not exists (
         select 1 from public.document_sector_tags t
          where t.document_id = doc.id and t.sector_id = issuer.sector_id
       )
      on conflict do nothing;
      get diagnostics row_count_now = row_count;
      added := added + row_count_now;
    end if;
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
     where r.is_active and r.applies_to in ('documents', 'both')
     order by r.priority, r.id
  loop
    if rule.rule_type = 'source' then
      matched := lower(coalesce(doc.provider_id, '')) = rule.pattern;
    else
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

-- ---------------------------------------------------------------------------
-- 3. Series tagger
-- ---------------------------------------------------------------------------

create or replace function public.apply_series_sector_rules(p_series_id text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  ser record;
  body text;
  rule record;
  matched boolean;
  added integer := 0;
  row_count_now integer;
begin
  select s.id, s.provider_id, s.name, s.definition into ser from public.economic_series s where s.id = p_series_id;
  if ser.id is null then
    raise exception 'No such series' using errcode = '23503';
  end if;

  body := lower(coalesce(ser.name, '') || ' ' || coalesce(ser.definition, ''));

  for rule in
    select r.rule_type, lower(btrim(r.match_pattern)) as pattern, r.sector_id, r.sub_sector_id
      from public.sector_classification_rules r
     where r.is_active and r.applies_to in ('series', 'both')
     order by r.priority, r.id
  loop
    if rule.rule_type = 'source' then
      matched := lower(ser.provider_id) = rule.pattern;
    else
      matched := body ~ (
        case when rule.pattern ~ '^\w' then '\m' else '' end
        || regexp_replace(rule.pattern, '([.^$|?*+()\[\]{}\\])', '\\\1', 'g')
        || case when rule.pattern ~ '\w$' then '\M' else '' end
      );
    end if;
    continue when not matched;

    insert into public.series_sector_tags (series_id, sector_id, sub_sector_id, tagged_by_system, tag_basis)
    select ser.id, rule.sector_id, rule.sub_sector_id, 'rule_classifier',
           left(format('%s rule matched: %s', initcap(rule.rule_type), rule.pattern), 500)
     where not exists (
       select 1 from public.series_sector_tags t
        where t.series_id = ser.id and t.sector_id = rule.sector_id
     )
    on conflict do nothing;
    get diagnostics row_count_now = row_count;
    added := added + row_count_now;
  end loop;

  return added;
end;
$$;

revoke all on function public.apply_series_sector_rules(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Series tag review
-- ---------------------------------------------------------------------------

create or replace function public.review_series_sector_tag(
  p_tag_id uuid,
  p_actor uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  tag record;
  is_self boolean;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
    and not exists (select 1 from public.platform_staff where user_id = p_actor and role in ('analyst', 'editor')) then
    raise exception 'Staff review required' using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected', 'withdrawn') then
    raise exception 'Decision must be approved, rejected, or withdrawn' using errcode = '23514';
  end if;

  select * into tag from public.series_sector_tags where id = p_tag_id for update;
  if tag.id is null then
    raise exception 'No such tag: %', p_tag_id using errcode = '23503';
  end if;

  if not (tag.review_status = 'pending'
          or (tag.review_status = 'approved' and p_decision = 'withdrawn')) then
    raise exception 'That tag has already been %', tag.review_status using errcode = '23514';
  end if;

  if p_decision = 'withdrawn' and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Withdrawal requires a non-blank reason (rule 6)' using errcode = '23514';
  end if;

  is_self := tag.tagged_by is not null and tag.tagged_by = p_actor;

  if is_self and p_decision <> 'withdrawn' and public.setting_bool('review.require_two_person', false) then
    raise exception 'Two-person review is required: the tagger may not review their own tag'
      using errcode = '42501';
  end if;

  if tag.review_status = 'approved' then
    insert into public.audit_logs (actor_user_id, action, details)
    values (p_actor, 'vault.series_tag.withdrawn', jsonb_build_object(
      'tag_id', tag.id,
      'series_id', tag.series_id,
      'sector_id', tag.sector_id,
      'sub_sector_id', tag.sub_sector_id,
      'approved_by', tag.reviewed_by,
      'approved_at', tag.reviewed_at,
      'self_reviewed', tag.self_reviewed,
      'reason', left(btrim(p_reason), 500)
    ));
  end if;

  perform set_config('sfi.sector_tag_review', '1', true);
  update public.series_sector_tags
     set review_status = p_decision,
         reviewed_by = p_actor,
         reviewed_at = now(),
         self_reviewed = case when p_decision = 'withdrawn' then tag.self_reviewed else is_self end,
         withdrawal_reason = case when p_decision = 'withdrawn' then left(btrim(p_reason), 500) else null end
   where id = p_tag_id;
end;
$$;

revoke all on function public.review_series_sector_tag(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_series_sector_tag(uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Staff re-run over every record
-- ---------------------------------------------------------------------------

create or replace function public.run_sector_backfill(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  doc_added integer := 0;
  ser_added integer := 0;
  r record;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
     and not exists (select 1 from public.platform_staff where user_id = p_actor and role in ('analyst', 'editor')) then
    raise exception 'Staff review required' using errcode = '42501';
  end if;

  for r in select id from public.documents order by created_at loop
    doc_added := doc_added + public.apply_sector_rules(r.id);
  end loop;
  for r in select id from public.economic_series order by id loop
    ser_added := ser_added + public.apply_series_sector_rules(r.id);
  end loop;

  insert into public.audit_logs (actor_user_id, action, details)
  values (p_actor, 'vault.sector_backfill', jsonb_build_object('documents_tagged', doc_added, 'series_tagged', ser_added));

  return jsonb_build_object('documents', doc_added, 'series', ser_added);
end;
$$;

revoke all on function public.run_sector_backfill(uuid) from public, anon, authenticated;
grant execute on function public.run_sector_backfill(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Classify existing records once (pending tags only)
-- ---------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in select id from public.documents order by created_at loop
    perform public.apply_sector_rules(r.id);
  end loop;
  for r in select id from public.economic_series order by id loop
    perform public.apply_series_sector_rules(r.id);
  end loop;
end $$;
