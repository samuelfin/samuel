-- Samuel Vault — Stage D: sector storylines over the Phase 8 AI layer.
--
-- Reuses ai_runs, ai_citations, ai_briefing_drafts and review_ai_briefing_draft.
-- A model only ever produces a pending_review draft (rule 11). Evidence is
-- approved, licensed data whose active licence allows AI processing (rules 1, 8).
-- Generation and public display are separate switches, both off by default.

-- ---------------------------------------------------------------------------
-- 0. Stage A fix: review_sector_tag trusts its p_actor argument, so it must not
--    be callable by end users. The server verifies the staff role, then calls
--    it with the service role — the same pattern as review_international.
-- ---------------------------------------------------------------------------

revoke execute on function public.review_sector_tag(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_sector_tag(uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 1. Settings (absent or false = off)
-- ---------------------------------------------------------------------------

insert into public.platform_settings (key, value, description) values
  (
    'sector_storylines.enabled',
    'false'::jsonb,
    'When true, staff may request AI sector storyline drafts and approved storylines may display. Requires SFI_AI_ENABLED and an approved provider adapter.'
  ),
  (
    'isa.adviser_registration_resolved',
    'false'::jsonb,
    'Set true only after counsel confirms the ISA 2025 adviser-registration question. Gates public display of AI sector storylines.'
  )
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Sector link on briefing drafts (immutable once written)
-- ---------------------------------------------------------------------------

alter table public.ai_briefing_drafts
  add column if not exists sector_id text references public.sectors (id);

create index if not exists ai_briefing_drafts_sector_approved_idx
  on public.ai_briefing_drafts (sector_id, reviewed_at desc)
  where status = 'approved' and sector_id is not null;

create or replace function public.guard_ai_briefing_draft_update()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.run_id is distinct from old.run_id or new.created_by is distinct from old.created_by
     or new.title is distinct from old.title or new.body is distinct from old.body
     or new.sector_id is distinct from old.sector_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Briefing content is immutable; create a new draft' using errcode = '42501';
  end if;
  if old.status <> 'pending_review' or new.status not in ('approved', 'rejected')
     or new.reviewed_by is distinct from auth.uid() or new.reviewed_at is null then
    raise exception 'Only a reviewer may decide a pending AI briefing' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Citations may point at an approved economic observation
-- ---------------------------------------------------------------------------

alter table public.ai_citations
  add column if not exists observation_id bigint references public.economic_observations (id) on delete restrict;

alter table public.ai_citations drop constraint if exists ai_citations_evidence_type_check;
alter table public.ai_citations add constraint ai_citations_evidence_type_check
  check (evidence_type in ('financial_statement', 'announcement', 'document', 'event', 'economic_observation'));

alter table public.ai_citations drop constraint if exists ai_citations_observation_link_check;
alter table public.ai_citations add constraint ai_citations_observation_link_check
  check ((evidence_type = 'economic_observation') = (observation_id is not null));

-- ---------------------------------------------------------------------------
-- 4. Context bundle for one sector. Structured fields only — never raw
--    document text. Service role only; the caller passes the verified actor.
--    Statement lines are grouped per statement page (cited by statement id);
--    observations are cited by a stable id derived from the observation id.
-- ---------------------------------------------------------------------------

create or replace function public.sector_storyline_evidence(
  p_actor uuid,
  p_sector text,
  result_limit integer default 24
)
returns table (
  evidence_type text,
  evidence_id uuid,
  observation_id bigint,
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
  if p_actor is null
     or (not exists (select 1 from public.platform_admins a where a.user_id = p_actor)
         and not exists (select 1 from public.platform_staff s where s.user_id = p_actor and s.role in ('analyst', 'editor'))) then
    raise exception 'Staff role required for sector storylines' using errcode = '42501';
  end if;
  if not public.setting_bool('sector_storylines.enabled', false) then
    raise exception 'Sector storylines are switched off' using errcode = '55000';
  end if;
  if p_sector is null or not exists (select 1 from public.sectors x where x.id = p_sector) then
    raise exception 'Unknown sector' using errcode = '22023';
  end if;
  if result_limit is null or result_limit < 1 or result_limit > 40 then
    raise exception 'Result limit must be between 1 and 40' using errcode = '22023';
  end if;

  return query
  with fin as (
    select 'financial_statement'::text as kind, s.id as eid, null::bigint as oid,
           s.source_record_id as srid, s.document_id as did, l.source_page as pg,
           c.name || ' — ' || s.statement_type || ', period ending ' || s.period_end::text as label,
           left(
             'Issuer-reported figures (' || s.period_type || ' ' || s.statement_type || ', ' ||
             case when s.audited then 'audited' else 'unaudited' end || ', ' ||
             case when s.consolidated then 'consolidated' else 'company-only' end || '; standardized values in ' ||
             s.currency || ' absolute units): ' ||
             string_agg(
               replace(l.line_item, '_', ' ') || ' — original ' || l.value_reported::text || ' ' ||
               coalesce(l.reported_magnitude, 'units') || ', standardized ' || l.value_standardised::text ||
               case when l.as_restated then ' (restated)' else '' end,
               '; ' order by l.line_item
             ) || '.',
             3000
           ) as body,
           d.source_uri as uri, s.period_start as pstart, s.period_end as pend, sr.retrieved_at as fetched,
           lic.id as lid, lic.status as lstatus, lic.allows_ai_processing as ai_ok, s.reviewed_at as verified
      from public.financial_statements s
      join public.financial_statement_lines l on l.statement_id = s.id
      join public.companies c on c.id = s.company_id and c.review_status = 'approved' and c.sector_id = p_sector
      join public.documents d on d.id = s.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      join public.source_records sr on sr.id = s.source_record_id and sr.document_id = s.document_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where s.review_status = 'approved' and s.reviewed_at is not null
       and l.value_reported is not null and l.source_page is not null
     group by s.id, l.source_page, c.name, d.source_uri, sr.retrieved_at, lic.id, lic.status, lic.allows_ai_processing
     order by s.period_end desc, s.reviewed_at desc
     limit result_limit
  ),
  obs_ranked as (
    select o.id as oid, o.series_id, o.period_start, o.period_end, o.value, o.source_record_id, o.reviewed_at,
           es.name as series_name, es.unit, es.magnitude,
           sr.source_uri as uri, sr.source_page as pg, sr.retrieved_at as fetched,
           lic.id as lid, lic.status as lstatus, lic.allows_ai_processing as ai_ok,
           row_number() over (partition by o.series_id order by o.period_end desc) as rn
      from public.economic_observations o
      join public.economic_series es on es.id = o.series_id
      join public.source_records sr on sr.id = o.source_record_id and sr.dataset_id = es.dataset_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where o.review_status = 'approved' and o.reviewed_at is not null
       and exists (
         select 1 from public.series_sector_tags t
          where t.series_id = o.series_id and t.sector_id = p_sector and t.review_status = 'approved'
       )
  ),
  obs as (
    select 'economic_observation'::text as kind,
           md5('economic_observation:' || r.oid::text)::uuid as eid, r.oid,
           r.source_record_id as srid, null::uuid as did, r.pg,
           r.series_name as label,
           'Source-reported observation: ' || r.value::text || ' ' || r.unit ||
             case when r.magnitude <> 'units' then ' (' || r.magnitude || ')' else '' end ||
             ' for the period ' || r.period_start::text || ' to ' || r.period_end::text ||
             '. Reported by the source; not calculated by SFI.' as body,
           r.uri, r.period_start as pstart, r.period_end as pend, r.fetched,
           r.lid, r.lstatus, r.ai_ok, r.reviewed_at as verified
      from obs_ranked r
     where r.rn <= 6
     order by r.period_end desc
     limit result_limit
  ),
  evidence as (
    select * from fin
    union all
    select * from obs
  )
  select e.kind, e.eid, e.oid, e.srid, e.did, e.pg, e.label, e.body, e.uri, e.pstart, e.pend,
         e.fetched, e.lid, e.lstatus, e.ai_ok, e.verified
    from evidence e
   order by e.verified desc nulls last, e.eid
   limit result_limit;
end;
$$;

revoke all on function public.sector_storyline_evidence(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.sector_storyline_evidence(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Public storylines: approved drafts only, with their citations, behind
--    both the storyline switch and the ISA 2025 switch.
-- ---------------------------------------------------------------------------

create or replace function public.public_sector_storylines(p_sector text)
returns table (
  id uuid,
  title text,
  body text,
  approved_at timestamptz,
  citations jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select d.id, d.title, d.body, d.reviewed_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'title', c.source_title,
                    'source_uri', c.source_uri,
                    'page', c.page,
                    'period_start', c.period_start,
                    'period_end', c.period_end,
                    'retrieved_at', c.retrieved_at
                  ) order by c.created_at, c.id)
             from public.ai_citations c
            where c.run_id = d.run_id
         ), '[]'::jsonb)
    from public.ai_briefing_drafts d
   where d.sector_id = p_sector
     and d.status = 'approved'
     and d.reviewed_at is not null
     and public.setting_bool('sector_storylines.enabled', false)
     and public.setting_bool('isa.adviser_registration_resolved', false)
   order by d.reviewed_at desc
   limit 10;
$$;

revoke all on function public.public_sector_storylines(text) from public;
grant execute on function public.public_sector_storylines(text) to anon, authenticated, service_role;
