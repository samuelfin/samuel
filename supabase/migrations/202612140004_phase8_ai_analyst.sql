-- Phase 8: AI analyst foundation.
-- AI is an explain-only layer. Retrieval is limited to approved records whose
-- active licence explicitly allows AI processing. Model output is never a core
-- record and every human-created event/exposure starts pending.

insert into public.entitlements (plan_id, feature, quota)
select id, 'ai_assistant', null
from public.subscription_plans
where slug = 'free'
on conflict (plan_id, feature) do nothing;

insert into public.entitlements (plan_id, feature, quota)
select id, 'event_impact_map', null
from public.subscription_plans
where slug = 'free'
on conflict (plan_id, feature) do nothing;

create table if not exists public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  question text not null check (char_length(btrim(question)) between 1 and 2000),
  request_kind text not null check (request_kind in ('company', 'person', 'prospectus', 'briefing', 'general')),
  outcome text not null check (outcome in ('answered', 'abstained', 'provider_unavailable', 'blocked')),
  answer text,
  provider_id text,
  model_version text,
  prompt_version text not null,
  uncertainty text not null check (uncertainty in ('low', 'medium', 'high', 'insufficient_evidence')),
  created_at timestamptz not null default now(),
  check ((outcome = 'answered') = (answer is not null)),
  check ((outcome = 'answered') = (provider_id is not null and model_version is not null))
);
create index if not exists ai_runs_user_created_idx on public.ai_runs(user_id, created_at desc);
alter table public.ai_runs enable row level security;
revoke all on public.ai_runs from anon, authenticated;
grant select on public.ai_runs to authenticated;
grant select, insert on public.ai_runs to service_role;
create policy "Users read own AI runs" on public.ai_runs for select to authenticated using (user_id = auth.uid());
create trigger ai_runs_forbid_update before update on public.ai_runs for each row execute function public.forbid_update();
create trigger ai_runs_forbid_delete before delete on public.ai_runs for each row execute function public.forbid_delete();

create table if not exists public.ai_citations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.ai_runs(id) on delete restrict,
  evidence_type text not null check (evidence_type in ('financial_statement', 'announcement', 'document', 'event')),
  evidence_id uuid not null,
  source_record_id uuid not null references public.source_records(id) on delete restrict,
  document_id uuid references public.documents(id) on delete restrict,
  page integer check (page is null or page > 0),
  period_start date,
  period_end date,
  source_title text not null,
  source_uri text,
  retrieved_at timestamptz not null,
  licence_id uuid not null references public.data_licences(id) on delete restrict,
  licence_status text not null check (licence_status = 'active'),
  licence_allows_ai_processing boolean not null check (licence_allows_ai_processing),
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(run_id, evidence_type, evidence_id, page)
);
create index if not exists ai_citations_run_idx on public.ai_citations(run_id);
alter table public.ai_citations enable row level security;
revoke all on public.ai_citations from anon, authenticated;
grant select on public.ai_citations to authenticated;
grant select, insert on public.ai_citations to service_role;
create policy "Users read citations for own AI runs" on public.ai_citations for select to authenticated
  using (exists (select 1 from public.ai_runs r where r.id = run_id and r.user_id = auth.uid()));
create trigger ai_citations_forbid_update before update on public.ai_citations for each row execute function public.forbid_update();
create trigger ai_citations_forbid_delete before delete on public.ai_citations for each row execute function public.forbid_delete();

create table if not exists public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.ai_runs(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  rating text not null check (rating in ('helpful', 'not_helpful', 'incorrect_citation', 'missing_evidence')),
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.ai_feedback enable row level security;
revoke all on public.ai_feedback from anon, authenticated;
grant select on public.ai_feedback to authenticated;
grant select, insert on public.ai_feedback to service_role;
create policy "Users read own AI feedback" on public.ai_feedback for select to authenticated using (user_id = auth.uid());
create trigger ai_feedback_forbid_update before update on public.ai_feedback for each row execute function public.forbid_update();
create trigger ai_feedback_forbid_delete before delete on public.ai_feedback for each row execute function public.forbid_delete();

create table if not exists public.ai_briefing_drafts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null unique references public.ai_runs(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 8000),
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'pending_review') = (reviewed_at is null))
);
alter table public.ai_briefing_drafts enable row level security;
revoke all on public.ai_briefing_drafts from anon, authenticated;
grant select on public.ai_briefing_drafts to authenticated;
grant select, insert on public.ai_briefing_drafts to service_role;
create policy "Authors see own AI briefing drafts" on public.ai_briefing_drafts for select to authenticated using (created_by = auth.uid());
create policy "Editors see AI briefing drafts" on public.ai_briefing_drafts for select to authenticated
  using (public.has_staff_role(array['editor', 'publisher']) or public.is_platform_admin());
create trigger ai_briefing_drafts_forbid_delete before delete on public.ai_briefing_drafts for each row execute function public.forbid_delete();

create or replace function public.review_ai_briefing_draft(target_id uuid, decision text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.is_platform_admin() and not public.has_staff_role(array['editor', 'publisher']) then
    raise exception 'Actor cannot review AI briefings' using errcode = '42501';
  end if;
  if decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  update public.ai_briefing_drafts
     set status = decision, reviewed_by = auth.uid(), reviewed_at = now()
   where id = target_id and status = 'pending_review';
  if not found then raise exception 'No pending briefing draft found' using errcode = 'P0002'; end if;
  insert into public.audit_logs(actor_user_id, action, details)
  values (auth.uid(), 'ai_briefing_' || decision, jsonb_build_object('draft_id', target_id));
end;
$$;
revoke all on function public.review_ai_briefing_draft(uuid, text) from public, anon;
grant execute on function public.review_ai_briefing_draft(uuid, text) to authenticated;

create or replace function public.guard_ai_briefing_draft_update()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.run_id is distinct from old.run_id or new.created_by is distinct from old.created_by
     or new.title is distinct from old.title or new.body is distinct from old.body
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
create trigger ai_briefing_drafts_review_only before update on public.ai_briefing_drafts
for each row execute function public.guard_ai_briefing_draft_update();

-- Human-sourced event-impact map. This stores exposure evidence, never a forecast
-- or a causal conclusion. Rows are not visible until approved by a reviewer.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 240),
  event_type text not null check (event_type in ('policy', 'project', 'macro', 'regulatory', 'other')),
  summary text not null check (char_length(btrim(summary)) between 1 and 3000),
  region text,
  occurred_at date,
  source_record_id uuid not null references public.source_records(id),
  document_id uuid not null references public.documents(id),
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'withdrawn')),
  created_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((review_status = 'approved') = (reviewed_at is not null))
);
create table if not exists public.company_event_exposures (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete restrict,
  exposure_basis text not null check (exposure_basis in ('direct', 'sector', 'region')),
  explanation text not null check (char_length(btrim(explanation)) between 1 and 2000),
  source_record_id uuid not null references public.source_records(id),
  document_id uuid not null references public.documents(id),
  source_page integer check (source_page is null or source_page > 0),
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'withdrawn')),
  created_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(event_id, company_id, exposure_basis, source_record_id),
  check ((review_status = 'approved') = (reviewed_at is not null))
);
alter table public.events enable row level security;
alter table public.company_event_exposures enable row level security;
revoke all on public.events, public.company_event_exposures from anon, authenticated;
grant select on public.events, public.company_event_exposures to authenticated;
create policy "Readers see approved events" on public.events for select to authenticated
  using (review_status = 'approved' or public.is_platform_admin() or public.has_staff_role(array['analyst', 'editor']));
create policy "Readers see approved event exposures" on public.company_event_exposures for select to authenticated
  using (review_status = 'approved' or public.is_platform_admin() or public.has_staff_role(array['analyst', 'editor']));
grant insert on public.events, public.company_event_exposures to authenticated;
create policy "Analysts create pending events" on public.events for insert to authenticated
  with check ((public.has_staff_role(array['analyst', 'editor']) or public.is_platform_admin())
    and review_status = 'pending' and created_by = auth.uid() and reviewed_by is null and reviewed_at is null);
create policy "Analysts create pending exposures" on public.company_event_exposures for insert to authenticated
  with check ((public.has_staff_role(array['analyst', 'editor']) or public.is_platform_admin())
    and review_status = 'pending' and created_by = auth.uid() and reviewed_by is null and reviewed_at is null);

create or replace function public.guard_ai_event_review_update()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.title is distinct from old.title or new.event_type is distinct from old.event_type
     or new.summary is distinct from old.summary or new.region is distinct from old.region
     or new.occurred_at is distinct from old.occurred_at or new.source_record_id is distinct from old.source_record_id
     or new.document_id is distinct from old.document_id or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Event facts are immutable; create a corrected event record' using errcode = '42501';
  end if;
  if old.review_status <> 'pending' or new.review_status not in ('approved', 'rejected')
     or new.reviewed_by is distinct from auth.uid() or new.reviewed_at is null then
    raise exception 'Only a reviewer may decide a pending event' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger events_review_only before update on public.events for each row execute function public.guard_ai_event_review_update();

create or replace function public.guard_ai_exposure_review_update()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.event_id is distinct from old.event_id or new.company_id is distinct from old.company_id
     or new.exposure_basis is distinct from old.exposure_basis or new.explanation is distinct from old.explanation
     or new.source_record_id is distinct from old.source_record_id or new.document_id is distinct from old.document_id
     or new.source_page is distinct from old.source_page or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Exposure facts are immutable; create a corrected exposure record' using errcode = '42501';
  end if;
  if old.review_status <> 'pending' or new.review_status not in ('approved', 'rejected')
     or new.reviewed_by is distinct from auth.uid() or new.reviewed_at is null then
    raise exception 'Only a reviewer may decide a pending exposure' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger exposures_review_only before update on public.company_event_exposures for each row execute function public.guard_ai_exposure_review_update();

create or replace function public.review_ai_event(target_id uuid, decision text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_platform_admin() and not public.has_staff_role(array['editor']) then
    raise exception 'Actor cannot review events' using errcode = '42501';
  end if;
  if decision not in ('approved', 'rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  update public.events set review_status = decision, reviewed_by = auth.uid(), reviewed_at = now()
   where id = target_id and review_status = 'pending';
  if not found then raise exception 'No pending event found' using errcode = 'P0002'; end if;
  insert into public.audit_logs(actor_user_id, action, details) values (auth.uid(), 'ai_event_' || decision, jsonb_build_object('event_id', target_id));
end;
$$;
revoke all on function public.review_ai_event(uuid, text) from public, anon;
grant execute on function public.review_ai_event(uuid, text) to authenticated;

create or replace function public.review_ai_event_exposure(target_id uuid, decision text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_platform_admin() and not public.has_staff_role(array['analyst', 'editor']) then
    raise exception 'Actor cannot review event exposures' using errcode = '42501';
  end if;
  if decision not in ('approved', 'rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  update public.company_event_exposures set review_status = decision, reviewed_by = auth.uid(), reviewed_at = now()
   where id = target_id and review_status = 'pending';
  if not found then raise exception 'No pending exposure found' using errcode = 'P0002'; end if;
  insert into public.audit_logs(actor_user_id, action, details) values (auth.uid(), 'ai_exposure_' || decision, jsonb_build_object('exposure_id', target_id));
end;
$$;
revoke all on function public.review_ai_event_exposure(uuid, text) from public, anon;
grant execute on function public.review_ai_event_exposure(uuid, text) to authenticated;

create or replace function public.guard_ai_event_source()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if not exists (
    select 1 from public.documents d
    where d.id = new.document_id and d.review_status = 'approved'
      and public.is_displayable_source(new.source_record_id)
      and exists (select 1 from public.source_records sr where sr.id = new.source_record_id and sr.document_id = d.id
                    and coalesce(d.source_uri, sr.source_uri) is not null)
  ) then raise exception 'Event source must be an approved, displayable document' using errcode = '23514'; end if;
  return new;
end;
$$;
create trigger events_source_guard before insert on public.events for each row execute function public.guard_ai_event_source();
create trigger exposures_source_guard before insert on public.company_event_exposures for each row execute function public.guard_ai_event_source();

create or replace function public.audit_ai_event_insert()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into public.audit_logs(actor_user_id, action, details)
  values (auth.uid(), case when tg_table_name = 'events' then 'ai_event_recorded' else 'ai_event_exposure_recorded' end,
          jsonb_build_object('id', new.id, 'review_status', new.review_status));
  return new;
end;
$$;
create trigger events_audit_insert after insert on public.events for each row execute function public.audit_ai_event_insert();
create trigger exposures_audit_insert after insert on public.company_event_exposures for each row execute function public.audit_ai_event_insert();

create or replace function public.guard_ai_exposure_parent()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if not exists (select 1 from public.events where id = new.event_id and review_status = 'approved') then
    raise exception 'Exposure must refer to an approved event' using errcode = '23514';
  end if;
  if not exists (select 1 from public.companies where id = new.company_id and review_status = 'approved') then
    raise exception 'Exposure must refer to an approved company' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger exposures_parent_guard before insert on public.company_event_exposures for each row execute function public.guard_ai_exposure_parent();

create or replace function public.reader_event_impact()
returns table (
  event_id uuid, event_title text, event_type text, event_summary text, region text, occurred_at date,
  event_source_uri text, event_retrieved_at timestamptz, exposure_id uuid, exposure_basis text,
  exposure_explanation text, source_page integer, company_id uuid, company_name text,
  exposure_source_uri text, exposure_retrieved_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.id, e.title, e.event_type, e.summary, e.region, e.occurred_at, coalesce(d.source_uri, sr.source_uri),
         sr.retrieved_at, x.id, x.exposure_basis, x.explanation, x.source_page,
         c.id, c.name, coalesce(xd.source_uri, xsr.source_uri), xsr.retrieved_at
    from public.events e
    join public.documents d on d.id = e.document_id and d.review_status = 'approved'
    join public.source_records sr on sr.id = e.source_record_id
    join public.company_event_exposures x on x.event_id = e.id and x.review_status = 'approved'
    join public.companies c on c.id = x.company_id and c.review_status = 'approved'
    join public.documents xd on xd.id = x.document_id and xd.review_status = 'approved'
    join public.source_records xsr on xsr.id = x.source_record_id
   where auth.uid() is not null
     and public.check_entitlement(auth.uid(), 'event_impact_map')
     and e.review_status = 'approved'
     and coalesce(d.source_uri, sr.source_uri) is not null
     and coalesce(xd.source_uri, xsr.source_uri) is not null
     and public.is_displayable_source(e.source_record_id)
     and public.is_displayable_source(x.source_record_id)
   order by e.occurred_at desc nulls last, e.created_at desc
   limit 100;
$$;
revoke all on function public.reader_event_impact() from public, anon;
grant execute on function public.reader_event_impact() to authenticated;

-- The RPC is the retrieval boundary. It never returns a row unless the user has
-- the feature entitlement, the record is approved/published, and its own source
-- licence is active and explicitly permits AI processing.
create or replace function public.ai_retrieve_evidence(search_terms text[], result_limit integer default 8)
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
       and exists (select 1 from unnest(search_terms) t where c.name ilike '%' || t || '%' or l.line_item ilike '%' || t || '%')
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
       and exists (select 1 from unnest(search_terms) t where a.headline ilike '%' || t || '%' or coalesce(a.summary, '') ilike '%' || t || '%')
    union all
    select 'document'::text, r.id, sr.id, d.id, r.source_page,
           p.full_name || ' — ' || coalesce(r.role_title, rc.name),
           coalesce(r.role_title, rc.name) || ' at ' || c.name || ' from ' || r.valid_from::text ||
             coalesce(' to ' || r.valid_to::text, ' (current end date not recorded)') || '.',
           d.source_uri, r.valid_from, r.valid_to, sr.retrieved_at, lic.id, lic.status, lic.allows_ai_processing, r.reviewed_at
      from public.company_roles r
      join public.people p on p.id = r.person_id and p.review_status = 'approved'
      join public.companies c on c.id = r.company_id and c.review_status = 'approved'
      join public.person_role_catalogue rc on rc.id = r.role_code
      join public.documents d on d.id = r.document_id and d.review_status = 'approved' and d.licence_class <> 'unverified'
      join public.source_records sr on sr.document_id = d.id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where r.review_status = 'approved' and r.withdrawn_at is null
       and public.company_role_is_published(r.id)
       and exists (select 1 from unnest(search_terms) t where p.full_name ilike '%' || t || '%' or c.name ilike '%' || t || '%' or coalesce(r.role_title, rc.name) ilike '%' || t || '%')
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
      join public.source_records sr on sr.id = o.source_record_id and sr.document_id = o.document_id
      join public.datasets ds on ds.id = sr.dataset_id and ds.is_active
      join public.data_licences lic on lic.id = ds.licence_id and lic.provider_id = ds.provider_id and lic.status = 'active'
        and lic.allows_display and lic.allows_ai_processing and (lic.valid_from is null or lic.valid_from <= current_date)
        and (lic.valid_to is null or lic.valid_to >= current_date)
     where o.review_status = 'approved' and public.public_offer_is_published(o.id)
       and exists (select 1 from public.public_offer_documents pod
                    where pod.offer_id = o.id and pod.document_id = o.document_id
                      and pod.role = 'prospectus' and pod.review_status = 'approved')
       and exists (select 1 from unnest(search_terms) t where c.name ilike '%' || t || '%' or o.offer_name ilike '%' || t || '%')
  )
  select e.kind, e.eid, e.srid, e.did, e.pg, e.label, e.body, e.uri,
         e.pstart, e.pend, e.fetched, e.lid, e.lstatus, e.ai_ok, e.verified
    from evidence e
   order by e.fetched desc
   limit least(greatest(coalesce(result_limit, 8), 1), 12);
end;
$$;
revoke all on function public.ai_retrieve_evidence(text[], integer) from public, anon;
grant execute on function public.ai_retrieve_evidence(text[], integer) to authenticated;
