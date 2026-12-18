-- Samuel Vault — Stage A: sector taxonomy, sub-sectors, many-to-many tags,
-- rule-based classification rules, review function and write-once guards.
--
-- Database names are neutral and descriptive. The user-facing name
-- "Samuel Vault" lives in lib/brand.ts and never touches the schema.

-- ---------------------------------------------------------------------------
-- 1. Sub-sectors
-- ---------------------------------------------------------------------------

create table if not exists public.sub_sectors (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,47}$'),
  sector_id text not null references public.sectors (id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create index if not exists sub_sectors_sector_idx on public.sub_sectors (sector_id);

alter table public.sub_sectors enable row level security;
revoke all on public.sub_sectors from anon, authenticated;
grant select on public.sub_sectors to anon, authenticated;
grant all on public.sub_sectors to service_role;

drop policy if exists "Anyone may read sub-sectors" on public.sub_sectors;
create policy "Anyone may read sub-sectors" on public.sub_sectors
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Sector version history (rule 6 — no in-place edits, no deletes)
-- ---------------------------------------------------------------------------

create table if not exists public.sector_versions (
  id bigint generated always as identity primary key,
  sector_id text not null references public.sectors (id),
  name text not null,
  classification text not null,
  version integer not null default 1,
  changed_by uuid not null references auth.users (id),
  changed_at timestamptz not null default now(),
  reason text not null check (char_length(btrim(reason)) between 1 and 500)
);

create index if not exists sector_versions_sector_idx on public.sector_versions (sector_id, version desc);

alter table public.sector_versions enable row level security;
revoke all on public.sector_versions from anon, authenticated;
grant select on public.sector_versions to authenticated;
grant all on public.sector_versions to service_role;

drop policy if exists "Staff may read sector versions" on public.sector_versions;
create policy "Staff may read sector versions" on public.sector_versions
  for select to authenticated using (
    public.is_platform_admin() or public.has_staff_role(array['analyst', 'editor'])
  );

create or replace function public.guard_sector_version()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Sector versions are append-only and cannot be deleted'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Sector versions are immutable; record a new version instead'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists sector_versions_guard on public.sector_versions;
create trigger sector_versions_guard
  before update or delete on public.sector_versions
  for each row execute function public.guard_sector_version();

-- ---------------------------------------------------------------------------
-- 3. Document sector tags — many-to-many with provenance
-- ---------------------------------------------------------------------------

create table if not exists public.document_sector_tags (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete restrict,
  sector_id text not null references public.sectors (id),
  sub_sector_id text references public.sub_sectors (id),
  tagged_by uuid references auth.users (id),
  tagged_by_system text check (tagged_by_system in ('rule_classifier', 'llm_classifier') or tagged_by_system is null),
  tag_basis text not null check (char_length(btrim(tag_basis)) between 1 and 500),
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'withdrawn')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  self_reviewed boolean not null default false,
  withdrawal_reason text check (
    withdrawal_reason is null
    or char_length(btrim(withdrawal_reason)) between 1 and 500
  ),
  created_at timestamptz not null default now()
);

create unique index if not exists document_sector_tags_uniq_with_sub
  on public.document_sector_tags (document_id, sector_id, sub_sector_id)
  where sub_sector_id is not null;
create unique index if not exists document_sector_tags_uniq_no_sub
  on public.document_sector_tags (document_id, sector_id)
  where sub_sector_id is null;

create index if not exists document_sector_tags_doc_idx on public.document_sector_tags (document_id);
create index if not exists document_sector_tags_sector_idx on public.document_sector_tags (sector_id) where review_status = 'approved';

alter table public.document_sector_tags enable row level security;
revoke all on public.document_sector_tags from anon, authenticated;
grant select on public.document_sector_tags to anon, authenticated;
grant all on public.document_sector_tags to service_role;

drop policy if exists "Public sees approved tags" on public.document_sector_tags;
create policy "Public sees approved tags" on public.document_sector_tags
  for select to anon using (review_status = 'approved');

drop policy if exists "Staff sees all tags" on public.document_sector_tags;
create policy "Staff sees all tags" on public.document_sector_tags
  for select to authenticated using (
    review_status = 'approved'
    or public.is_platform_admin()
    or public.has_staff_role(array['analyst', 'editor'])
  );

-- Write-once guard: no direct UPDATE or DELETE. Changes go through review_sector_tag.
create or replace function public.guard_sector_tag()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Sector tags are not deleted; withdraw them with a reason (rule 6)'
      using errcode = '42501';
  end if;
  -- Only the review function sets the session flag
  if coalesce(current_setting('sfi.sector_tag_review', true), '') <> '1' then
    raise exception 'Sector tags may only be changed through review_sector_tag'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists sector_tag_guard on public.document_sector_tags;
create trigger sector_tag_guard
  before update or delete on public.document_sector_tags
  for each row execute function public.guard_sector_tag();

-- ---------------------------------------------------------------------------
-- 4. Series sector tags — same pattern
-- ---------------------------------------------------------------------------

create table if not exists public.series_sector_tags (
  id uuid primary key default gen_random_uuid(),
  series_id text not null references public.economic_series (id),
  sector_id text not null references public.sectors (id),
  sub_sector_id text references public.sub_sectors (id),
  tagged_by uuid references auth.users (id),
  tagged_by_system text check (tagged_by_system in ('rule_classifier', 'llm_classifier') or tagged_by_system is null),
  tag_basis text not null check (char_length(btrim(tag_basis)) between 1 and 500),
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'withdrawn')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  self_reviewed boolean not null default false,
  withdrawal_reason text,
  created_at timestamptz not null default now()
);

create unique index if not exists series_sector_tags_uniq_with_sub
  on public.series_sector_tags (series_id, sector_id, sub_sector_id)
  where sub_sector_id is not null;
create unique index if not exists series_sector_tags_uniq_no_sub
  on public.series_sector_tags (series_id, sector_id)
  where sub_sector_id is null;

alter table public.series_sector_tags enable row level security;
revoke all on public.series_sector_tags from anon, authenticated;
grant select on public.series_sector_tags to anon, authenticated;
grant all on public.series_sector_tags to service_role;

drop policy if exists "Public sees approved series tags" on public.series_sector_tags;
create policy "Public sees approved series tags" on public.series_sector_tags
  for select to anon using (review_status = 'approved');

drop policy if exists "Staff sees all series tags" on public.series_sector_tags;
create policy "Staff sees all series tags" on public.series_sector_tags
  for select to authenticated using (
    review_status = 'approved'
    or public.is_platform_admin()
    or public.has_staff_role(array['analyst', 'editor'])
  );

-- Same write-once guard
drop trigger if exists series_tag_guard on public.series_sector_tags;
create trigger series_tag_guard
  before update or delete on public.series_sector_tags
  for each row execute function public.guard_sector_tag();

-- ---------------------------------------------------------------------------
-- 5. Classification rules (source-to-sector and keyword-to-sector)
-- ---------------------------------------------------------------------------

create table if not exists public.sector_classification_rules (
  id bigint generated always as identity primary key,
  rule_type text not null check (rule_type in ('source', 'keyword')),
  match_pattern text not null check (char_length(btrim(match_pattern)) between 1 and 200),
  sector_id text not null references public.sectors (id),
  sub_sector_id text references public.sub_sectors (id),
  priority integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.sector_classification_rules enable row level security;
revoke all on public.sector_classification_rules from anon, authenticated;
grant select on public.sector_classification_rules to authenticated;
grant all on public.sector_classification_rules to service_role;

drop policy if exists "Staff reads classification rules" on public.sector_classification_rules;
create policy "Staff reads classification rules" on public.sector_classification_rules
  for select to authenticated using (
    public.is_platform_admin() or public.has_staff_role(array['analyst', 'editor'])
  );

-- Seed initial rules
insert into public.sector_classification_rules (rule_type, match_pattern, sector_id, priority) values
  ('source', 'opec', 'oil_and_gas', 10),
  ('source', 'eia', 'oil_and_gas', 10),
  ('source', 'cbn', 'financial_services', 10),
  ('source', 'nbs', 'agriculture', 20),
  ('keyword', 'crude oil', 'oil_and_gas', 50),
  ('keyword', 'petroleum', 'oil_and_gas', 50),
  ('keyword', 'nnpc', 'oil_and_gas', 50),
  ('keyword', 'interest rate', 'financial_services', 50),
  ('keyword', 'monetary policy', 'financial_services', 50),
  ('keyword', 'inflation', 'financial_services', 60),
  ('keyword', 'kilowatt', 'utilities', 50),
  ('keyword', 'grid', 'utilities', 60),
  ('keyword', 'generation capacity', 'utilities', 50),
  ('keyword', 'cement', 'industrial_goods', 50),
  ('keyword', 'telecoms', 'ict', 50),
  ('keyword', 'subscribers', 'ict', 60),
  ('keyword', 'arpu', 'ict', 50)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 6. Review function — review_sector_tag
-- ---------------------------------------------------------------------------

create or replace function public.review_sector_tag(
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
  -- Permission check
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
    and not exists (select 1 from public.platform_staff where user_id = p_actor and role in ('analyst', 'editor')) then
    raise exception 'Staff review required' using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected', 'withdrawn') then
    raise exception 'Decision must be approved, rejected, or withdrawn' using errcode = '23514';
  end if;

  select * into tag from public.document_sector_tags where id = p_tag_id for update;
  if tag.id is null then
    raise exception 'No such tag: %', p_tag_id using errcode = '23503';
  end if;
  if tag.review_status <> 'pending' then
    raise exception 'That tag has already been %', tag.review_status using errcode = '23514';
  end if;

  -- Withdrawal requires a reason (rule 6)
  if p_decision = 'withdrawn' and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Withdrawal requires a non-blank reason (rule 6)' using errcode = '23514';
  end if;

  -- Self-review check (rule 9)
  is_self := tag.tagged_by is not null and tag.tagged_by = p_actor;

  if is_self and public.setting_bool('review.require_two_person', false) then
    raise exception 'Two-person review is required: the tagger may not review their own tag'
      using errcode = '42501';
  end if;

  -- Apply through the guard bypass
  perform set_config('sfi.sector_tag_review', '1', true);
  update public.document_sector_tags
     set review_status = p_decision,
         reviewed_by = p_actor,
         reviewed_at = now(),
         self_reviewed = is_self,
         withdrawal_reason = case when p_decision = 'withdrawn' then p_reason else null end
   where id = p_tag_id;
end;
$$;

revoke all on function public.review_sector_tag(uuid, uuid, text, text) from public, anon;
grant execute on function public.review_sector_tag(uuid, uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Grants for the sfi_collector role (pending tags only)
-- ---------------------------------------------------------------------------

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'sfi_collector') then
    grant select on public.sectors, public.sub_sectors, public.sector_classification_rules to sfi_collector;
    grant insert on public.document_sector_tags to sfi_collector;
    grant insert on public.series_sector_tags to sfi_collector;
  end if;
end $$;
