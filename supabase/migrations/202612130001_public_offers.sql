-- Samuel Terminal — Phase 4: IPO Centre
--
-- Five tables for public offers on the NGX — IPOs, rights issues, public offers
-- for sale and supplementary share sales. Every table follows the 3e pattern:
-- born-pending guard, versioned corrections with declared-diff trigger, review
-- function, withdrawal with reason, append-only row guard.
--
-- Participation channels are behind a settings switch (show_participation_channels,
-- default false) until counsel answers the ISA 2025 question. Only a platform_admin
-- can change the switch, and every change is audit-logged.
--
-- Two published predicates:
--   IPOs / new-issuer offers: approved offer + approved regulator-approval or
--     exchange-notice document + displayable sources.
--   Secondary offers (rights_issue, offer_for_sale, supplementary on a listed
--     company): approved offer + verified instrument + displayable sources.

-- ---------------------------------------------------------------------------
-- 0. Settings switch for participation channels
-- ---------------------------------------------------------------------------

insert into public.platform_settings (key, value, description) values
  (
    'ipo.show_participation_channels',
    'false'::jsonb,
    'When true, approved participation channels are shown to readers. Off by default until counsel answers the ISA 2025 question about whether displaying channels counts as promoting an offer.'
  )
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. public_offers — the offer record
-- ---------------------------------------------------------------------------

create table if not exists public.public_offers (
  id uuid primary key default gen_random_uuid(),

  -- The issuer. The company must exist in the companies table; whether it needs
  -- to be in the pilot universe or pre-registered is an open decision (spec §8.1).
  company_id uuid not null references public.companies (id),

  -- What kind of offer this is.
  offer_type text not null check (offer_type in ('ipo', 'rights_issue', 'offer_for_sale', 'supplementary')),
  security_type text not null check (security_type in ('ordinary_shares', 'preference_shares', 'bonds')),

  -- The offer's own name, as stated in the prospectus.
  offer_name text not null check (char_length(offer_name) between 2 and 500),
  constraint public_offers_offer_name_no_cntrl check (offer_name !~ '[[:cntrl:]]'),

  -- Figure-provenance columns: price
  price_low numeric check (price_low > 0),
  price_high numeric check (price_high > 0),
  price_fixed numeric check (price_fixed > 0),
  price_currency char(3) check (price_currency ~ '^[A-Z]{3}$'),

  -- At least one price figure needs a currency
  constraint public_offers_price_needs_currency check (
    (price_low is null and price_high is null and price_fixed is null)
    or price_currency is not null
  ),
  -- A book-build range needs both ends; a fixed price has no range
  constraint public_offers_price_range_check check (
    (price_low is null) = (price_high is null)
  ),
  constraint public_offers_price_choice_check check (
    not (price_fixed is not null and price_low is not null)
  ),

  -- Units offered, minimum application
  units_offered bigint check (units_offered > 0),
  min_application_units bigint check (min_application_units > 0),
  min_application_value numeric check (min_application_value > 0),

  -- Expected proceeds
  expected_proceeds_low numeric check (expected_proceeds_low > 0),
  expected_proceeds_high numeric check (expected_proceeds_high > 0),
  proceeds_currency char(3) check (proceeds_currency ~ '^[A-Z]{3}$'),
  constraint public_offers_proceeds_needs_currency check (
    (expected_proceeds_low is null and expected_proceeds_high is null)
    or proceeds_currency is not null
  ),

  -- Post-listing status, entered from exchange notice after listing
  post_listing_status text check (
    post_listing_status is null
    or post_listing_status in ('listed', 'withdrawn', 'lapsed', 'oversubscribed_and_listed', 'undersubscribed')
  ),

  -- Note
  note text check (note is null or (char_length(note) between 2 and 500 and note !~ '[[:cntrl:]]')),

  -- Provenance: every figure traces to a document and page
  document_id uuid not null references public.documents (id),
  source_page integer not null check (source_page >= 1),
  source_record_id uuid references public.source_records (id),

  -- Version chain
  root_offer_id uuid not null references public.public_offers (id) deferrable initially deferred,
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.public_offers (id),
  changed_fields text[],
  correction_reason text check (
    correction_reason is null
    or (char_length(correction_reason) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),

  -- Review
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,

  -- Withdrawal
  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text,

  -- Authorship
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists public_offers_one_live_successor
  on public.public_offers (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

create index if not exists public_offers_company_idx
  on public.public_offers (company_id, created_at desc);
create index if not exists public_offers_chain_idx
  on public.public_offers (root_offer_id, version);
create index if not exists public_offers_pending_idx
  on public.public_offers (created_at) where review_status = 'pending';

-- ---------------------------------------------------------------------------
-- 2. public_offer_milestones
-- ---------------------------------------------------------------------------

create table if not exists public.public_offer_milestones (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.public_offers (id),

  milestone_type text not null check (milestone_type in (
    'opening', 'closing', 'extension', 'allotment', 'listing',
    'book_build_open', 'book_build_close', 'refund'
  )),
  on_date date not null,
  date_precision text not null check (date_precision in ('day', 'month', 'year')),

  note text check (note is null or (char_length(note) between 2 and 500 and note !~ '[[:cntrl:]]')),

  document_id uuid not null references public.documents (id),
  source_page integer not null check (source_page >= 1),
  source_record_id uuid references public.source_records (id),

  -- Version chain
  root_milestone_id uuid not null references public.public_offer_milestones (id) deferrable initially deferred,
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.public_offer_milestones (id),
  changed_fields text[],
  correction_reason text check (
    correction_reason is null
    or (char_length(correction_reason) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),

  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,

  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text,

  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists public_offer_milestones_one_live_successor
  on public.public_offer_milestones (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

create index if not exists public_offer_milestones_offer_idx
  on public.public_offer_milestones (offer_id, milestone_type);

-- ---------------------------------------------------------------------------
-- 3. public_offer_documents
-- ---------------------------------------------------------------------------

create table if not exists public.public_offer_documents (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.public_offers (id),

  document_id uuid not null references public.documents (id),
  role text not null check (role in (
    'prospectus', 'abridged_particulars', 'exchange_notice',
    'regulator_approval', 'allotment_letter', 'pricing_supplement', 'other'
  )),

  note text check (note is null or (char_length(note) between 2 and 500 and note !~ '[[:cntrl:]]')),

  source_record_id uuid references public.source_records (id),

  -- Version chain
  root_offer_doc_id uuid not null references public.public_offer_documents (id) deferrable initially deferred,
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.public_offer_documents (id),
  changed_fields text[],
  correction_reason text check (
    correction_reason is null
    or (char_length(correction_reason) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),

  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,

  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text,

  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists public_offer_documents_one_live_successor
  on public.public_offer_documents (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

create index if not exists public_offer_documents_offer_idx
  on public.public_offer_documents (offer_id, role);

-- ---------------------------------------------------------------------------
-- 4. public_offer_risks
-- ---------------------------------------------------------------------------

create table if not exists public.public_offer_risks (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.public_offers (id),

  risk_category text not null check (char_length(risk_category) between 2 and 200 and risk_category !~ '[[:cntrl:]]'),
  risk_summary text not null check (char_length(risk_summary) between 2 and 2000 and risk_summary !~ '[[:cntrl:]]'),

  document_id uuid not null references public.documents (id),
  source_page integer not null check (source_page >= 1),
  source_record_id uuid references public.source_records (id),

  note text check (note is null or (char_length(note) between 2 and 500 and note !~ '[[:cntrl:]]')),

  -- Version chain
  root_risk_id uuid not null references public.public_offer_risks (id) deferrable initially deferred,
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.public_offer_risks (id),
  changed_fields text[],
  correction_reason text check (
    correction_reason is null
    or (char_length(correction_reason) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),

  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,

  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text,

  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists public_offer_risks_one_live_successor
  on public.public_offer_risks (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

create index if not exists public_offer_risks_offer_idx
  on public.public_offer_risks (offer_id);

-- ---------------------------------------------------------------------------
-- 5. public_offer_participation_channels
-- ---------------------------------------------------------------------------

create table if not exists public.public_offer_participation_channels (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.public_offers (id),

  channel_name text not null check (char_length(channel_name) between 2 and 300 and channel_name !~ '[[:cntrl:]]'),
  channel_type text not null check (channel_type in ('stockbroker', 'receiving_bank', 'e_ipo_portal', 'registrar')),

  link text check (link is null or link ~ '^https://'),
  constraint public_offer_channels_link_no_cntrl check (link is null or link !~ '[[:cntrl:]]'),
  constraint public_offer_channels_link_length check (link is null or char_length(link) between 9 and 2000),

  -- Evidence: the exchange notice, broker circular or regulator letter that names the channel
  evidence_document_id uuid not null references public.documents (id),
  evidence_page integer not null check (evidence_page >= 1),

  note text check (note is null or (char_length(note) between 2 and 500 and note !~ '[[:cntrl:]]')),

  source_record_id uuid references public.source_records (id),

  -- Version chain
  root_channel_id uuid not null references public.public_offer_participation_channels (id) deferrable initially deferred,
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.public_offer_participation_channels (id),
  changed_fields text[],
  correction_reason text check (
    correction_reason is null
    or (char_length(correction_reason) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),

  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,

  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text,

  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists public_offer_channels_one_live_successor
  on public.public_offer_participation_channels (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

create index if not exists public_offer_channels_offer_idx
  on public.public_offer_participation_channels (offer_id);

-- ---------------------------------------------------------------------------
-- 6a. Published predicate
-- ---------------------------------------------------------------------------
--
-- Two paths:
--   IPOs (offer_type = 'ipo'): the offer is approved or withdrawn, AND the
--     offer has at least one approved public_offer_document with role
--     regulator_approval or exchange_notice (proving the offer is real), AND
--     every source record in the published chain passes is_displayable_source.
--   Secondary (rights_issue, offer_for_sale, supplementary): the offer is
--     approved or withdrawn, AND the issuer's instrument is verified (the 3e
--     gate), AND every source record in the published chain passes
--     is_displayable_source.

create or replace function public.public_offer_is_published(target uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.public_offers o
      join public.companies c on c.id = o.company_id
     where o.id = target
       and o.review_status in ('approved', 'withdrawn')
       and c.review_status = 'approved'
       -- IPO path: at least one approved regulator-approval or exchange-notice
       -- document on this offer.
       -- Secondary path: the issuer's instrument is verified.
       and case
         when o.offer_type = 'ipo' then exists (
           select 1
             from public.public_offer_documents d
            where d.offer_id = o.id
              and d.review_status = 'approved'
              and d.role in ('regulator_approval', 'exchange_notice')
         )
         else exists (
           select 1
             from public.instruments i
            where i.company_id = o.company_id
              and i.review_status = 'approved'
              and i.verified_retrieved_at is not null
         )
       end
       -- Every source in the published chain must be displayable. A pending or
       -- rejected version was never published, so its source is not checked.
       and not exists (
         select 1
           from public.public_offers v
          where v.root_offer_id = o.root_offer_id
            and v.review_status in ('approved', 'superseded', 'withdrawn')
            and not public.is_displayable_source(v.source_record_id)
       )
  );
$$;

revoke all on function public.public_offer_is_published(uuid) from public, anon;
grant execute on function public.public_offer_is_published(uuid) to authenticated, service_role;

-- Channels add a second gate: the settings switch must also be on. Since
-- setting_bool is restricted to service_role (review_hardening), the check
-- runs in a security-definer wrapper so the RLS policy can call it as
-- authenticated.
create or replace function public.public_offer_channel_is_visible(target_offer uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.public_offer_is_published(target_offer)
     and public.setting_bool('ipo.show_participation_channels', false);
$$;

revoke all on function public.public_offer_channel_is_visible(uuid) from public, anon;
grant execute on function public.public_offer_channel_is_visible(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6b. RLS on all five tables
-- ---------------------------------------------------------------------------

alter table public.public_offers enable row level security;
revoke all on public.public_offers from anon, authenticated;
grant select on public.public_offers to authenticated;
grant all on public.public_offers to service_role;

drop policy if exists "Readers see public offers" on public.public_offers;
create policy "Readers see public offers" on public.public_offers
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or public.public_offer_is_published(id)
);

alter table public.public_offer_milestones enable row level security;
revoke all on public.public_offer_milestones from anon, authenticated;
grant select on public.public_offer_milestones to authenticated;
grant all on public.public_offer_milestones to service_role;

drop policy if exists "Readers see public offer milestones" on public.public_offer_milestones;
create policy "Readers see public offer milestones" on public.public_offer_milestones
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or (review_status in ('approved', 'withdrawn')
      and public.public_offer_is_published(offer_id)
      and public.is_displayable_source(source_record_id))
);

alter table public.public_offer_documents enable row level security;
revoke all on public.public_offer_documents from anon, authenticated;
grant select on public.public_offer_documents to authenticated;
grant all on public.public_offer_documents to service_role;

drop policy if exists "Readers see public offer documents" on public.public_offer_documents;
create policy "Readers see public offer documents" on public.public_offer_documents
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or (review_status in ('approved', 'withdrawn')
      and public.public_offer_is_published(offer_id)
      and public.is_displayable_source(source_record_id))
);

alter table public.public_offer_risks enable row level security;
revoke all on public.public_offer_risks from anon, authenticated;
grant select on public.public_offer_risks to authenticated;
grant all on public.public_offer_risks to service_role;

drop policy if exists "Readers see public offer risks" on public.public_offer_risks;
create policy "Readers see public offer risks" on public.public_offer_risks
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or (review_status in ('approved', 'withdrawn')
      and public.public_offer_is_published(offer_id)
      and public.is_displayable_source(source_record_id))
);

alter table public.public_offer_participation_channels enable row level security;
revoke all on public.public_offer_participation_channels from anon, authenticated;
grant select on public.public_offer_participation_channels to authenticated;
grant all on public.public_offer_participation_channels to service_role;

drop policy if exists "Readers see public offer channels" on public.public_offer_participation_channels;
create policy "Readers see public offer channels" on public.public_offer_participation_channels
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or (review_status in ('approved', 'withdrawn')
      and public.public_offer_channel_is_visible(offer_id)
      and public.is_displayable_source(source_record_id))
);

-- ---------------------------------------------------------------------------
-- 7. Born-pending guards
-- ---------------------------------------------------------------------------

create or replace function public.guard_public_offer_born_pending()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.review_status <> 'pending'
     or new.review_reason is not null
     or new.reviewed_by is not null
     or new.reviewed_at is not null
     or new.review_self_approved
     or new.withdrawn_by is not null
     or new.withdrawn_at is not null
     or new.withdrawal_reason is not null then
    raise exception 'A public offer row is recorded pending; approval is a person''s act'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists public_offers_born_pending on public.public_offers;
create trigger public_offers_born_pending
  before insert on public.public_offers
  for each row execute function public.guard_public_offer_born_pending();

drop trigger if exists public_offer_milestones_born_pending on public.public_offer_milestones;
create trigger public_offer_milestones_born_pending
  before insert on public.public_offer_milestones
  for each row execute function public.guard_public_offer_born_pending();

drop trigger if exists public_offer_documents_born_pending on public.public_offer_documents;
create trigger public_offer_documents_born_pending
  before insert on public.public_offer_documents
  for each row execute function public.guard_public_offer_born_pending();

drop trigger if exists public_offer_risks_born_pending on public.public_offer_risks;
create trigger public_offer_risks_born_pending
  before insert on public.public_offer_risks
  for each row execute function public.guard_public_offer_born_pending();

drop trigger if exists public_offer_channels_born_pending on public.public_offer_participation_channels;
create trigger public_offer_channels_born_pending
  before insert on public.public_offer_participation_channels
  for each row execute function public.guard_public_offer_born_pending();

-- ---------------------------------------------------------------------------
-- 8. Row guards (refuse DELETE, immutability, transition rules)
-- ---------------------------------------------------------------------------

create or replace function public.guard_public_offer_row()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  new_values jsonb;
  old_values jsonb;
  movable text[];
  col text;
begin
  if tg_op = 'DELETE' then
    raise exception 'Public offer rows are append-only and cannot be deleted; withdraw instead'
      using errcode = '42501';
  end if;

  new_values := to_jsonb(new);
  old_values := to_jsonb(old);

  foreach col in array array['recorded_by', 'reviewed_by', 'withdrawn_by'] loop
    if (new_values -> col) = 'null'::jsonb
       and (old_values -> col) <> 'null'::jsonb
       and not exists (select 1 from auth.users u where u.id = (old_values ->> col)::uuid) then
      new_values := new_values - col;
      old_values := old_values - col;
    end if;
  end loop;

  if new.review_status is not distinct from old.review_status then
    if new_values is distinct from old_values then
      raise exception 'Public offer values are immutable; record a new version to correct them'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if not (
    (old.review_status = 'pending' and new.review_status in ('approved', 'rejected'))
    or (old.review_status = 'approved' and new.review_status in ('superseded', 'withdrawn'))
  ) then
    raise exception 'Invalid review transition % -> %', old.review_status, new.review_status
      using errcode = '23514';
  end if;

  movable := case new.review_status
    when 'approved' then array['review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved']
    when 'rejected' then array['review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved']
    when 'superseded' then array['review_status']
    else array['review_status', 'withdrawn_by', 'withdrawn_at', 'withdrawal_reason']
  end;
  if (new_values - movable) is distinct from (old_values - movable) then
    raise exception 'Public offer values are immutable; record a new version to correct them'
      using errcode = '42501';
  end if;

  if new.review_status in ('approved', 'rejected') and (new.reviewed_by is null or new.reviewed_at is null) then
    raise exception 'A review is made by a person, at a time' using errcode = '23514';
  end if;
  if new.review_status in ('approved', 'rejected') then
    if new.review_self_approved is distinct from (old.recorded_by is null or old.recorded_by = new.reviewed_by) then
      raise exception 'review_self_approved must reflect whether the reviewer is the recorder'
        using errcode = '23514';
    end if;
    if new.review_self_approved and public.setting_bool('review.require_two_person', false) then
      raise exception 'Two-person review is on; this row may not be reviewed by its recorder'
        using errcode = '42501';
    end if;
  end if;
  if new.review_status = 'rejected' and nullif(btrim(coalesce(new.review_reason, '')), '') is null then
    raise exception 'A rejection carries its reason' using errcode = '23514';
  end if;
  if new.review_status = 'withdrawn'
     and (new.withdrawn_by is null or new.withdrawn_at is null or new.withdrawal_reason is null) then
    raise exception 'A withdrawal carries who made it, when, and why' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists public_offers_row on public.public_offers;
create trigger public_offers_row
  before update or delete on public.public_offers
  for each row execute function public.guard_public_offer_row();

drop trigger if exists public_offer_milestones_row on public.public_offer_milestones;
create trigger public_offer_milestones_row
  before update or delete on public.public_offer_milestones
  for each row execute function public.guard_public_offer_row();

drop trigger if exists public_offer_documents_row on public.public_offer_documents;
create trigger public_offer_documents_row
  before update or delete on public.public_offer_documents
  for each row execute function public.guard_public_offer_row();

drop trigger if exists public_offer_risks_row on public.public_offer_risks;
create trigger public_offer_risks_row
  before update or delete on public.public_offer_risks
  for each row execute function public.guard_public_offer_row();

drop trigger if exists public_offer_channels_row on public.public_offer_participation_channels;
create trigger public_offer_channels_row
  before update or delete on public.public_offer_participation_channels
  for each row execute function public.guard_public_offer_row();

-- ---------------------------------------------------------------------------
-- 9. Declared-diff guard for public_offers
-- ---------------------------------------------------------------------------

create or replace function public.public_offer_undeclarable_columns()
returns text[] language sql immutable set search_path = pg_catalog as $$
  select array[
    'id', 'root_offer_id', 'version', 'supersedes_id', 'changed_fields', 'correction_reason',
    'review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved',
    'recorded_by', 'created_at',
    'withdrawn_by', 'withdrawn_at', 'withdrawal_reason',
    'document_id', 'source_page', 'source_record_id'
  ]::text[];
$$;

create or replace function public.public_offer_declarable_columns()
returns text[] language sql stable set search_path = pg_catalog, public as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}'::text[])
    from pg_attribute a
   where a.attrelid = 'public.public_offers'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and a.attname::text <> all (public.public_offer_undeclarable_columns());
$$;

create or replace function public.guard_public_offer_diff()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  previous public.public_offers%rowtype;
  declarable text[] := public.public_offer_declarable_columns();
  new_values jsonb := to_jsonb(new);
  old_values jsonb;
  col text;
  expected_version integer;
  moved text[] := '{}';
  actual text[] := '{}';
  declared text[];
  unknown text[];
  repeated text[];
  undeclared text[];
  unchanged text[];
begin
  if new.supersedes_id is null then
    if new.changed_fields is not null then
      raise exception 'A first version has no changed fields' using errcode = '23514';
    end if;
    if new.correction_reason is not null then
      raise exception 'A first version has no correction reason' using errcode = '23514';
    end if;
    if new.version <> 1 or new.root_offer_id <> new.id then
      raise exception 'A first version is version 1 and the root of its own chain' using errcode = '23514';
    end if;
    return new;
  end if;

  select * into previous from public.public_offers where id = new.supersedes_id for update;
  if previous.id is null then
    raise exception 'No such public offer to correct: %', new.supersedes_id using errcode = '23503';
  end if;
  if previous.review_status <> 'approved' then
    raise exception 'A correction must supersede an approved version; this one is %', previous.review_status
      using errcode = '23514';
  end if;
  if new.root_offer_id <> previous.root_offer_id then
    raise exception 'A correction carries the root of the version it corrects' using errcode = '23514';
  end if;
  select max(version) + 1 into expected_version
    from public.public_offers where root_offer_id = previous.root_offer_id;
  if new.version <> expected_version then
    raise exception 'Versions are numbered consecutively; this one must be version %', expected_version
      using errcode = '23514';
  end if;

  if new.company_id is distinct from previous.company_id then moved := moved || 'company_id'::text; end if;
  if new.offer_type is distinct from previous.offer_type then moved := moved || 'offer_type'::text; end if;
  if new.security_type is distinct from previous.security_type then moved := moved || 'security_type'::text; end if;
  if cardinality(moved) > 0 then
    raise exception 'A correction must describe the same company, offer type and security type; % cannot change',
      array_to_string(moved, ', ') using errcode = '23514';
  end if;

  if nullif(btrim(coalesce(new.correction_reason, '')), '') is null then
    raise exception 'Say why this version changes; the correction reason is published' using errcode = '23514';
  end if;
  if new.changed_fields is null or cardinality(new.changed_fields) = 0 then
    raise exception 'A new version declares which fields it changes' using errcode = '23514';
  end if;

  select array_agg(f order by f) into repeated
    from (select f from unnest(new.changed_fields) f group by f having count(*) > 1) d;
  if repeated is not null then
    raise exception 'changed_fields names % more than once', array_to_string(repeated, ', ')
      using errcode = '23514';
  end if;

  select array_agg(distinct coalesce(f, '(empty)') order by coalesce(f, '(empty)')) into unknown
    from unnest(new.changed_fields) f
   where f is null or f <> all (declarable);
  if unknown is not null then
    raise exception 'Not a field a version can declare: %', array_to_string(unknown, ', ')
      using errcode = '23514';
  end if;

  old_values := to_jsonb(previous);
  foreach col in array declarable loop
    if (new_values -> col) is distinct from (old_values -> col) then
      actual := actual || col;
    end if;
  end loop;

  select coalesce(array_agg(distinct f order by f), '{}'::text[]) into declared from unnest(new.changed_fields) f;
  undeclared := array(select c from unnest(actual) c where c <> all (declared) order by c);
  unchanged := array(select c from unnest(declared) c where c <> all (actual) order by c);
  if cardinality(undeclared) > 0 then
    raise exception 'This version changes % but does not declare it', array_to_string(undeclared, ', ')
      using errcode = '23514';
  end if;
  if cardinality(unchanged) > 0 then
    raise exception 'This version declares % as changed, but its value is the same',
      array_to_string(unchanged, ', ') using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists public_offers_diff on public.public_offers;
create trigger public_offers_diff
  before insert on public.public_offers
  for each row execute function public.guard_public_offer_diff();

-- ---------------------------------------------------------------------------
-- 10. Generic declared-diff guard for child tables
-- ---------------------------------------------------------------------------

create or replace function public.guard_public_offer_child_diff()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  undeclarable text[] := array[
    'id', 'version', 'supersedes_id', 'changed_fields', 'correction_reason',
    'review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved',
    'recorded_by', 'created_at',
    'withdrawn_by', 'withdrawn_at', 'withdrawal_reason',
    'source_record_id'
  ];
  root_col text;
  new_values jsonb := to_jsonb(new);
  old_values jsonb;
  declarable text[];
  col text;
  expected_version integer;
  actual text[] := '{}';
  declared text[];
  unknown text[];
  repeated text[];
  undeclared text[];
  unchanged text[];
begin
  case tg_table_name
    when 'public_offer_milestones' then
      root_col := 'root_milestone_id';
      undeclarable := undeclarable || array['document_id', 'source_page']::text[];
    when 'public_offer_documents' then
      root_col := 'root_offer_doc_id';
    when 'public_offer_risks' then
      root_col := 'root_risk_id';
      undeclarable := undeclarable || array['document_id', 'source_page']::text[];
    when 'public_offer_participation_channels' then
      root_col := 'root_channel_id';
      undeclarable := undeclarable || array['evidence_document_id', 'evidence_page']::text[];
  end case;
  undeclarable := undeclarable || root_col;

  select coalesce(array_agg(a.attname::text order by a.attnum), '{}'::text[])
    into declarable
    from pg_attribute a
   where a.attrelid = tg_relid
     and a.attnum > 0
     and not a.attisdropped
     and a.attname::text <> all (undeclarable);

  if (new_values ->> 'supersedes_id') is null then
    if new.changed_fields is not null then
      raise exception 'A first version has no changed fields' using errcode = '23514';
    end if;
    if new.correction_reason is not null then
      raise exception 'A first version has no correction reason' using errcode = '23514';
    end if;
    if new.version <> 1 or (new_values ->> root_col) <> (new_values ->> 'id') then
      raise exception 'A first version is version 1 and the root of its own chain' using errcode = '23514';
    end if;
    return new;
  end if;

  execute format('select to_jsonb(t) from %I.%I t where id = $1 for update', tg_table_schema, tg_table_name)
    into old_values
    using (new_values ->> 'supersedes_id')::uuid;

  if old_values is null then
    raise exception 'No such row to correct: %', new_values ->> 'supersedes_id' using errcode = '23503';
  end if;
  if old_values ->> 'review_status' <> 'approved' then
    raise exception 'A correction must supersede an approved version; this one is %',
      old_values ->> 'review_status' using errcode = '23514';
  end if;
  if (new_values ->> root_col) <> (old_values ->> root_col) then
    raise exception 'A correction carries the root of the version it corrects' using errcode = '23514';
  end if;

  execute format('select max(version) + 1 from %I.%I where %I = $1', tg_table_schema, tg_table_name, root_col)
    into expected_version
    using (old_values ->> root_col)::uuid;
  if new.version <> expected_version then
    raise exception 'Versions are numbered consecutively; this one must be version %', expected_version
      using errcode = '23514';
  end if;

  if (new_values ->> 'offer_id') is distinct from (old_values ->> 'offer_id') then
    raise exception 'A correction must belong to the same offer' using errcode = '23514';
  end if;

  if nullif(btrim(coalesce(new.correction_reason, '')), '') is null then
    raise exception 'Say why this version changes; the correction reason is published' using errcode = '23514';
  end if;
  if new.changed_fields is null or cardinality(new.changed_fields) = 0 then
    raise exception 'A new version declares which fields it changes' using errcode = '23514';
  end if;

  select array_agg(f order by f) into repeated
    from (select f from unnest(new.changed_fields) f group by f having count(*) > 1) d;
  if repeated is not null then
    raise exception 'changed_fields names % more than once', array_to_string(repeated, ', ')
      using errcode = '23514';
  end if;

  select array_agg(distinct coalesce(f, '(empty)') order by coalesce(f, '(empty)')) into unknown
    from unnest(new.changed_fields) f
   where f is null or f <> all (declarable);
  if unknown is not null then
    raise exception 'Not a field a version can declare: %', array_to_string(unknown, ', ')
      using errcode = '23514';
  end if;

  foreach col in array declarable loop
    if (new_values -> col) is distinct from (old_values -> col) then
      actual := actual || col;
    end if;
  end loop;

  select coalesce(array_agg(distinct f order by f), '{}'::text[]) into declared from unnest(new.changed_fields) f;
  undeclared := array(select c from unnest(actual) c where c <> all (declared) order by c);
  unchanged := array(select c from unnest(declared) c where c <> all (actual) order by c);
  if cardinality(undeclared) > 0 then
    raise exception 'This version changes % but does not declare it', array_to_string(undeclared, ', ')
      using errcode = '23514';
  end if;
  if cardinality(unchanged) > 0 then
    raise exception 'This version declares % as changed, but its value is the same',
      array_to_string(unchanged, ', ') using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists public_offer_milestones_diff on public.public_offer_milestones;
create trigger public_offer_milestones_diff
  before insert on public.public_offer_milestones
  for each row execute function public.guard_public_offer_child_diff();

drop trigger if exists public_offer_documents_diff on public.public_offer_documents;
create trigger public_offer_documents_diff
  before insert on public.public_offer_documents
  for each row execute function public.guard_public_offer_child_diff();

drop trigger if exists public_offer_risks_diff on public.public_offer_risks;
create trigger public_offer_risks_diff
  before insert on public.public_offer_risks
  for each row execute function public.guard_public_offer_child_diff();

drop trigger if exists public_offer_channels_diff on public.public_offer_participation_channels;
create trigger public_offer_channels_diff
  before insert on public.public_offer_participation_channels
  for each row execute function public.guard_public_offer_child_diff();

-- ---------------------------------------------------------------------------
-- 11. One approved head per chain (deferred constraint trigger)
-- ---------------------------------------------------------------------------

create or replace function public.guard_public_offer_one_head()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if exists (
    select 1 from public.public_offers c
     where c.id = new.id and c.review_status = 'approved'
  ) and exists (
    select 1 from public.public_offers o
     where o.root_offer_id = new.root_offer_id
       and o.review_status = 'approved'
       and o.id <> new.id
  ) then
    raise exception 'A chain has more than one approved version' using errcode = '23514';
  end if;
  return null;
end;
$$;

drop trigger if exists public_offers_one_head on public.public_offers;
create constraint trigger public_offers_one_head
  after insert or update of review_status on public.public_offers
  deferrable initially deferred
  for each row execute function public.guard_public_offer_one_head();

-- ---------------------------------------------------------------------------
-- 12. Entry function: record_public_offer
-- ---------------------------------------------------------------------------

create or replace function public.record_public_offer(
  actor_user uuid,
  p_company_id uuid,
  p_offer_type text,
  p_security_type text,
  p_offer_name text,
  p_price_low numeric,
  p_price_high numeric,
  p_price_fixed numeric,
  p_price_currency char(3),
  p_units_offered bigint,
  p_min_application_units bigint,
  p_min_application_value numeric,
  p_expected_proceeds_low numeric,
  p_expected_proceeds_high numeric,
  p_proceeds_currency char(3),
  p_post_listing_status text,
  p_document_id uuid,
  p_source_page integer,
  p_note text,
  p_supersedes_id uuid default null,
  p_changed_fields text[] default null,
  p_correction_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  new_id uuid := gen_random_uuid();
  doc_status text;
  doc_licence text;
  source_record uuid;
  corrected public.public_offers%rowtype;
  chain_root uuid := new_id;
  chain_version integer := 1;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
  violated text;
  waiting record;
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter public offer figures' using errcode = '42501';
  end if;

  if p_offer_type is null or p_offer_type not in ('ipo', 'rights_issue', 'offer_for_sale', 'supplementary') then
    raise exception 'Unknown offer type: %', coalesce(p_offer_type, 'null') using errcode = '23514';
  end if;
  if p_security_type is null or p_security_type not in ('ordinary_shares', 'preference_shares', 'bonds') then
    raise exception 'Unknown security type: %', coalesce(p_security_type, 'null') using errcode = '23514';
  end if;
  if p_offer_name is null or char_length(btrim(p_offer_name)) < 2 then
    raise exception 'An offer needs a name of at least 2 characters' using errcode = '23514';
  end if;
  if btrim(p_offer_name) ~ '[[:cntrl:]]' then
    raise exception 'The offer name must not contain control characters' using errcode = '23514';
  end if;
  if p_price_low is not null and p_price_low <= 0 then
    raise exception 'Price low must be positive' using errcode = '23514';
  end if;
  if p_price_high is not null and p_price_high <= 0 then
    raise exception 'Price high must be positive' using errcode = '23514';
  end if;
  if p_price_fixed is not null and p_price_fixed <= 0 then
    raise exception 'Fixed price must be positive' using errcode = '23514';
  end if;
  if p_units_offered is not null and p_units_offered <= 0 then
    raise exception 'Units offered must be positive' using errcode = '23514';
  end if;
  if p_expected_proceeds_low is not null and p_expected_proceeds_low <= 0 then
    raise exception 'Expected proceeds must be positive' using errcode = '23514';
  end if;
  if p_expected_proceeds_high is not null and p_expected_proceeds_high <= 0 then
    raise exception 'Expected proceeds must be positive' using errcode = '23514';
  end if;
  if clean_note is not null
     and (char_length(clean_note) < 2 or char_length(clean_note) > 500 or clean_note ~ '[[:cntrl:]]') then
    raise exception 'The note must be 2 to 500 characters with no control characters' using errcode = '23514';
  end if;

  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'No such company: %', p_company_id using errcode = '23503';
  end if;

  if p_document_id is null then
    raise exception 'A public offer must cite a document' using errcode = '23514';
  end if;
  if p_source_page is null or p_source_page < 1 then
    raise exception 'Cite the page number (1 or more)' using errcode = '23514';
  end if;

  select review_status, licence_class into doc_status, doc_licence
    from public.documents where id = p_document_id;
  if doc_status is null then
    raise exception 'No such document: %', p_document_id using errcode = '23503';
  end if;
  if doc_status <> 'approved' then
    raise exception 'A public offer must cite an approved document' using errcode = '23514';
  end if;
  if doc_licence = 'unverified' then
    raise exception 'Cannot cite a document whose licence is unverified' using errcode = '23514';
  end if;

  select id into source_record
    from public.source_records
   where document_id = p_document_id
   order by retrieved_at, id
   limit 1;
  if source_record is null then
    raise exception 'That document has no provenance record' using errcode = '23503';
  end if;

  if p_supersedes_id is not null then
    select * into corrected from public.public_offers where id = p_supersedes_id for update;
    if corrected.id is null then
      raise exception 'No such public offer to correct: %', p_supersedes_id using errcode = '23503';
    end if;
    chain_root := corrected.root_offer_id;
    select max(version) + 1 into chain_version
      from public.public_offers where root_offer_id = chain_root;
  end if;

  begin
  insert into public.public_offers (
    id, company_id, offer_type, security_type, offer_name,
    price_low, price_high, price_fixed, price_currency,
    units_offered, min_application_units, min_application_value,
    expected_proceeds_low, expected_proceeds_high, proceeds_currency,
    post_listing_status, note,
    document_id, source_page, source_record_id,
    root_offer_id, version, supersedes_id, changed_fields, correction_reason,
    review_status, recorded_by
  ) values (
    new_id, p_company_id, p_offer_type, p_security_type, btrim(p_offer_name),
    p_price_low, p_price_high, p_price_fixed, p_price_currency,
    p_units_offered, p_min_application_units, p_min_application_value,
    p_expected_proceeds_low, p_expected_proceeds_high, p_proceeds_currency,
    p_post_listing_status, clean_note,
    p_document_id, p_source_page, source_record,
    chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    'pending', actor_user
  );
  exception when unique_violation then
    get stacked diagnostics violated = constraint_name;
    if violated <> 'public_offers_one_live_successor' then raise; end if;
    select id, version, review_status into waiting
      from public.public_offers
     where supersedes_id = p_supersedes_id and review_status <> 'rejected';
    raise exception 'Version % (%) already corrects that version and is %',
      waiting.version, waiting.id, waiting.review_status using errcode = '23505';
  end;

  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    case when p_supersedes_id is null then 'public_offer.recorded' else 'public_offer.revised' end,
    jsonb_build_object(
      'public_offer_id', new_id,
      'root_offer_id', chain_root,
      'company_id', p_company_id,
      'offer_type', p_offer_type,
      'version', chain_version,
      'supersedes_id', p_supersedes_id
    )
  );

  return new_id;
end;
$$;

revoke all on function public.record_public_offer(
  uuid, uuid, text, text, text,
  numeric, numeric, numeric, char, bigint, bigint, numeric,
  numeric, numeric, char, text, uuid, integer, text,
  uuid, text[], text
) from public, anon, authenticated;
grant execute on function public.record_public_offer(
  uuid, uuid, text, text, text,
  numeric, numeric, numeric, char, bigint, bigint, numeric,
  numeric, numeric, char, text, uuid, integer, text,
  uuid, text[], text
) to service_role;

-- ---------------------------------------------------------------------------
-- 13. Entry functions for child tables
-- ---------------------------------------------------------------------------

create or replace function public.record_public_offer_milestone(
  actor_user uuid,
  p_offer_id uuid,
  p_milestone_type text,
  p_on_date date,
  p_date_precision text,
  p_document_id uuid,
  p_source_page integer,
  p_note text,
  p_supersedes_id uuid default null,
  p_changed_fields text[] default null,
  p_correction_reason text default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_id uuid := gen_random_uuid();
  doc_status text; doc_licence text; source_record uuid;
  corrected record; chain_root uuid := new_id; chain_version integer := 1;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter public offer figures' using errcode = '42501';
  end if;
  if not exists (select 1 from public.public_offers where id = p_offer_id) then
    raise exception 'No such public offer: %', p_offer_id using errcode = '23503';
  end if;
  if p_milestone_type is null or p_milestone_type not in (
    'opening', 'closing', 'extension', 'allotment', 'listing',
    'book_build_open', 'book_build_close', 'refund'
  ) then
    raise exception 'Unknown milestone type: %', coalesce(p_milestone_type, 'null') using errcode = '23514';
  end if;
  if p_on_date is null then raise exception 'A milestone needs a date' using errcode = '23514'; end if;
  if p_date_precision is null or p_date_precision not in ('day', 'month', 'year') then
    raise exception 'Date precision must be day, month or year' using errcode = '23514';
  end if;

  if p_document_id is null then raise exception 'A milestone must cite a document' using errcode = '23514'; end if;
  if p_source_page is null or p_source_page < 1 then
    raise exception 'Cite the page number (1 or more)' using errcode = '23514';
  end if;
  select review_status, licence_class into doc_status, doc_licence from public.documents where id = p_document_id;
  if doc_status is null then raise exception 'No such document: %', p_document_id using errcode = '23503'; end if;
  if doc_status <> 'approved' then raise exception 'Must cite an approved document' using errcode = '23514'; end if;
  if doc_licence = 'unverified' then raise exception 'Cannot cite a document whose licence is unverified' using errcode = '23514'; end if;
  select id into source_record from public.source_records where document_id = p_document_id order by retrieved_at, id limit 1;
  if source_record is null then raise exception 'That document has no provenance record' using errcode = '23503'; end if;

  if p_supersedes_id is not null then
    select * into corrected from public.public_offer_milestones where id = p_supersedes_id for update;
    if corrected.id is null then raise exception 'No such milestone to correct: %', p_supersedes_id using errcode = '23503'; end if;
    chain_root := corrected.root_milestone_id;
    select max(version) + 1 into chain_version from public.public_offer_milestones where root_milestone_id = chain_root;
  end if;

  insert into public.public_offer_milestones (
    id, offer_id, milestone_type, on_date, date_precision, note,
    document_id, source_page, source_record_id,
    root_milestone_id, version, supersedes_id, changed_fields, correction_reason,
    review_status, recorded_by
  ) values (
    new_id, p_offer_id, p_milestone_type, p_on_date, p_date_precision, clean_note,
    p_document_id, p_source_page, source_record,
    chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    'pending', actor_user
  );

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer_milestone.recorded', jsonb_build_object('milestone_id', new_id, 'offer_id', p_offer_id));

  return new_id;
end;
$$;

revoke all on function public.record_public_offer_milestone(uuid, uuid, text, date, text, uuid, integer, text, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_public_offer_milestone(uuid, uuid, text, date, text, uuid, integer, text, uuid, text[], text) to service_role;

create or replace function public.record_public_offer_document(
  actor_user uuid,
  p_offer_id uuid,
  p_document_id uuid,
  p_role text,
  p_note text,
  p_supersedes_id uuid default null,
  p_changed_fields text[] default null,
  p_correction_reason text default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_id uuid := gen_random_uuid();
  doc_status text; source_record uuid;
  corrected record; chain_root uuid := new_id; chain_version integer := 1;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter public offer figures' using errcode = '42501';
  end if;
  if not exists (select 1 from public.public_offers where id = p_offer_id) then
    raise exception 'No such public offer: %', p_offer_id using errcode = '23503';
  end if;
  if p_role is null or p_role not in (
    'prospectus', 'abridged_particulars', 'exchange_notice',
    'regulator_approval', 'allotment_letter', 'pricing_supplement', 'other'
  ) then
    raise exception 'Unknown document role: %', coalesce(p_role, 'null') using errcode = '23514';
  end if;
  if p_document_id is null then raise exception 'A document link needs a document' using errcode = '23514'; end if;
  select review_status into doc_status from public.documents where id = p_document_id;
  if doc_status is null then raise exception 'No such document: %', p_document_id using errcode = '23503'; end if;
  if doc_status <> 'approved' then raise exception 'Must cite an approved document' using errcode = '23514'; end if;
  select id into source_record from public.source_records where document_id = p_document_id order by retrieved_at, id limit 1;

  if p_supersedes_id is not null then
    select * into corrected from public.public_offer_documents where id = p_supersedes_id for update;
    if corrected.id is null then raise exception 'No such offer document to correct: %', p_supersedes_id using errcode = '23503'; end if;
    chain_root := corrected.root_offer_doc_id;
    select max(version) + 1 into chain_version from public.public_offer_documents where root_offer_doc_id = chain_root;
  end if;

  insert into public.public_offer_documents (
    id, offer_id, document_id, role, note, source_record_id,
    root_offer_doc_id, version, supersedes_id, changed_fields, correction_reason,
    review_status, recorded_by
  ) values (
    new_id, p_offer_id, p_document_id, p_role, clean_note, source_record,
    chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    'pending', actor_user
  );

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer_document.recorded', jsonb_build_object('offer_doc_id', new_id, 'offer_id', p_offer_id));

  return new_id;
end;
$$;

revoke all on function public.record_public_offer_document(uuid, uuid, uuid, text, text, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_public_offer_document(uuid, uuid, uuid, text, text, uuid, text[], text) to service_role;

create or replace function public.record_public_offer_risk(
  actor_user uuid,
  p_offer_id uuid,
  p_risk_category text,
  p_risk_summary text,
  p_document_id uuid,
  p_source_page integer,
  p_note text,
  p_supersedes_id uuid default null,
  p_changed_fields text[] default null,
  p_correction_reason text default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_id uuid := gen_random_uuid();
  doc_status text; doc_licence text; source_record uuid;
  corrected record; chain_root uuid := new_id; chain_version integer := 1;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter public offer figures' using errcode = '42501';
  end if;
  if not exists (select 1 from public.public_offers where id = p_offer_id) then
    raise exception 'No such public offer: %', p_offer_id using errcode = '23503';
  end if;
  if p_risk_category is null or char_length(btrim(p_risk_category)) < 2 then
    raise exception 'A risk needs a category of at least 2 characters' using errcode = '23514';
  end if;
  if btrim(p_risk_category) ~ '[[:cntrl:]]' then
    raise exception 'The risk category must not contain control characters' using errcode = '23514';
  end if;
  if p_risk_summary is null or char_length(btrim(p_risk_summary)) < 2 then
    raise exception 'A risk needs a summary of at least 2 characters' using errcode = '23514';
  end if;
  if btrim(p_risk_summary) ~ '[[:cntrl:]]' then
    raise exception 'The risk summary must not contain control characters' using errcode = '23514';
  end if;

  if p_document_id is null then raise exception 'A risk must cite a document' using errcode = '23514'; end if;
  if p_source_page is null or p_source_page < 1 then raise exception 'Cite the page number (1 or more)' using errcode = '23514'; end if;
  select review_status, licence_class into doc_status, doc_licence from public.documents where id = p_document_id;
  if doc_status is null then raise exception 'No such document: %', p_document_id using errcode = '23503'; end if;
  if doc_status <> 'approved' then raise exception 'Must cite an approved document' using errcode = '23514'; end if;
  if doc_licence = 'unverified' then raise exception 'Cannot cite a document whose licence is unverified' using errcode = '23514'; end if;
  select id into source_record from public.source_records where document_id = p_document_id order by retrieved_at, id limit 1;
  if source_record is null then raise exception 'That document has no provenance record' using errcode = '23503'; end if;

  if p_supersedes_id is not null then
    select * into corrected from public.public_offer_risks where id = p_supersedes_id for update;
    if corrected.id is null then raise exception 'No such risk to correct: %', p_supersedes_id using errcode = '23503'; end if;
    chain_root := corrected.root_risk_id;
    select max(version) + 1 into chain_version from public.public_offer_risks where root_risk_id = chain_root;
  end if;

  insert into public.public_offer_risks (
    id, offer_id, risk_category, risk_summary, note,
    document_id, source_page, source_record_id,
    root_risk_id, version, supersedes_id, changed_fields, correction_reason,
    review_status, recorded_by
  ) values (
    new_id, p_offer_id, btrim(p_risk_category), btrim(p_risk_summary), clean_note,
    p_document_id, p_source_page, source_record,
    chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    'pending', actor_user
  );

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer_risk.recorded', jsonb_build_object('risk_id', new_id, 'offer_id', p_offer_id));

  return new_id;
end;
$$;

revoke all on function public.record_public_offer_risk(uuid, uuid, text, text, uuid, integer, text, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_public_offer_risk(uuid, uuid, text, text, uuid, integer, text, uuid, text[], text) to service_role;

create or replace function public.record_public_offer_channel(
  actor_user uuid,
  p_offer_id uuid,
  p_channel_name text,
  p_channel_type text,
  p_link text,
  p_evidence_document_id uuid,
  p_evidence_page integer,
  p_note text,
  p_supersedes_id uuid default null,
  p_changed_fields text[] default null,
  p_correction_reason text default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_id uuid := gen_random_uuid();
  doc_status text; doc_licence text; source_record uuid;
  corrected record; chain_root uuid := new_id; chain_version integer := 1;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
  clean_link text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter public offer figures' using errcode = '42501';
  end if;
  if not exists (select 1 from public.public_offers where id = p_offer_id) then
    raise exception 'No such public offer: %', p_offer_id using errcode = '23503';
  end if;
  if p_channel_name is null or char_length(btrim(p_channel_name)) < 2 then
    raise exception 'A channel needs a name of at least 2 characters' using errcode = '23514';
  end if;
  if btrim(p_channel_name) ~ '[[:cntrl:]]' then
    raise exception 'The channel name must not contain control characters' using errcode = '23514';
  end if;
  if p_channel_type is null or p_channel_type not in ('stockbroker', 'receiving_bank', 'e_ipo_portal', 'registrar') then
    raise exception 'Unknown channel type: %', coalesce(p_channel_type, 'null') using errcode = '23514';
  end if;
  if clean_link is not null and clean_link !~ '^https://' then
    raise exception 'Channel links must use https' using errcode = '23514';
  end if;

  if p_evidence_document_id is null then
    raise exception 'A participation channel must cite an evidence document' using errcode = '23514';
  end if;
  if p_evidence_page is null or p_evidence_page < 1 then
    raise exception 'Cite the page number (1 or more) of the evidence document' using errcode = '23514';
  end if;
  select review_status, licence_class into doc_status, doc_licence from public.documents where id = p_evidence_document_id;
  if doc_status is null then raise exception 'No such document: %', p_evidence_document_id using errcode = '23503'; end if;
  if doc_status <> 'approved' then raise exception 'Must cite an approved evidence document' using errcode = '23514'; end if;
  if doc_licence = 'unverified' then raise exception 'Cannot cite a document whose licence is unverified' using errcode = '23514'; end if;
  select id into source_record from public.source_records where document_id = p_evidence_document_id order by retrieved_at, id limit 1;
  if source_record is null then raise exception 'That document has no provenance record' using errcode = '23503'; end if;

  if p_supersedes_id is not null then
    select * into corrected from public.public_offer_participation_channels where id = p_supersedes_id for update;
    if corrected.id is null then raise exception 'No such channel to correct: %', p_supersedes_id using errcode = '23503'; end if;
    chain_root := corrected.root_channel_id;
    select max(version) + 1 into chain_version from public.public_offer_participation_channels where root_channel_id = chain_root;
  end if;

  insert into public.public_offer_participation_channels (
    id, offer_id, channel_name, channel_type, link, note,
    evidence_document_id, evidence_page, source_record_id,
    root_channel_id, version, supersedes_id, changed_fields, correction_reason,
    review_status, recorded_by
  ) values (
    new_id, p_offer_id, btrim(p_channel_name), p_channel_type, clean_link, clean_note,
    p_evidence_document_id, p_evidence_page, source_record,
    chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    'pending', actor_user
  );

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer_channel.recorded', jsonb_build_object('channel_id', new_id, 'offer_id', p_offer_id));

  return new_id;
end;
$$;

revoke all on function public.record_public_offer_channel(uuid, uuid, text, text, text, uuid, integer, text, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_public_offer_channel(uuid, uuid, text, text, text, uuid, integer, text, uuid, text[], text) to service_role;

-- ---------------------------------------------------------------------------
-- 14. Review functions
-- ---------------------------------------------------------------------------

create or replace function public.review_public_offer(
  target_id uuid,
  actor_user uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  act public.public_offers%rowtype;
  prev public.public_offers%rowtype;
  self_flag boolean;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not review public offers' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'A review decision is approved or rejected' using errcode = '23514';
  end if;

  select * into act from public.public_offers where id = target_id for update;
  if act.id is null then raise exception 'No such public offer: %', target_id using errcode = '23503'; end if;
  if act.review_status <> 'pending' then
    raise exception 'Already %', act.review_status using errcode = '23514';
  end if;
  if p_decision = 'rejected' and clean_reason is null then
    raise exception 'Say why this offer is being rejected' using errcode = '23514';
  end if;

  self_flag := act.recorded_by is null or act.recorded_by = actor_user;
  if self_flag and public.setting_bool('review.require_two_person', false) then
    raise exception 'Someone other than the recorder must review this' using errcode = '42501';
  end if;

  if p_decision = 'approved' and act.supersedes_id is not null then
    select * into prev from public.public_offers where id = act.supersedes_id for update;
    if prev.review_status is distinct from 'approved' then
      raise exception 'The version this corrects is no longer published (it is %)', coalesce(prev.review_status, 'missing')
        using errcode = '23514';
    end if;
  end if;

  update public.public_offers
     set review_status = p_decision,
         review_reason = clean_reason,
         reviewed_by = actor_user,
         reviewed_at = now(),
         review_self_approved = self_flag
   where id = target_id;

  if prev.id is not null then
    update public.public_offers set review_status = 'superseded' where id = prev.id;
  end if;

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer.' || p_decision,
    jsonb_build_object('public_offer_id', target_id, 'version', act.version,
      'review_self_approved', self_flag, 'superseded_id', prev.id));
end;
$$;

revoke all on function public.review_public_offer(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer(uuid, uuid, text, text) to service_role;

-- Generic child review
create or replace function public.review_public_offer_child(
  p_table text,
  target_id uuid,
  actor_user uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  row_data jsonb;
  root_col text;
  prev_data jsonb;
  self_flag boolean;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not review public offer data' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'A review decision is approved or rejected' using errcode = '23514';
  end if;

  case p_table
    when 'public_offer_milestones' then root_col := 'root_milestone_id';
    when 'public_offer_documents' then root_col := 'root_offer_doc_id';
    when 'public_offer_risks' then root_col := 'root_risk_id';
    when 'public_offer_participation_channels' then root_col := 'root_channel_id';
    else raise exception 'Unknown child table: %', p_table using errcode = '22023';
  end case;

  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table)
    into row_data using target_id;
  if row_data is null then raise exception 'No such row: %', target_id using errcode = '23503'; end if;
  if row_data ->> 'review_status' <> 'pending' then
    raise exception 'Already %', row_data ->> 'review_status' using errcode = '23514';
  end if;
  if p_decision = 'rejected' and clean_reason is null then
    raise exception 'Say why this row is being rejected' using errcode = '23514';
  end if;

  self_flag := (row_data ->> 'recorded_by') is null or (row_data ->> 'recorded_by') = actor_user::text;
  if self_flag and public.setting_bool('review.require_two_person', false) then
    raise exception 'Someone other than the recorder must review this' using errcode = '42501';
  end if;

  if p_decision = 'approved' and (row_data ->> 'supersedes_id') is not null then
    execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table)
      into prev_data using (row_data ->> 'supersedes_id')::uuid;
    if prev_data is null or prev_data ->> 'review_status' <> 'approved' then
      raise exception 'The version this corrects is no longer published' using errcode = '23514';
    end if;
  end if;

  execute format(
    'update public.%I set review_status = $1, review_reason = $2, reviewed_by = $3, reviewed_at = now(), review_self_approved = $4 where id = $5',
    p_table
  ) using p_decision, clean_reason, actor_user, self_flag, target_id;

  if prev_data is not null then
    execute format('update public.%I set review_status = ''superseded'' where id = $1', p_table)
      using (row_data ->> 'supersedes_id')::uuid;
  end if;

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, p_table || '.' || p_decision,
    jsonb_build_object('id', target_id, 'review_self_approved', self_flag));
end;
$$;

revoke all on function public.review_public_offer_child(text, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer_child(text, uuid, uuid, text, text) to service_role;

create or replace function public.review_public_offer_milestone(target_id uuid, actor_user uuid, p_decision text, p_reason text default null)
returns void language sql security definer set search_path = pg_catalog, public as $$
  select public.review_public_offer_child('public_offer_milestones', target_id, actor_user, p_decision, p_reason);
$$;
revoke all on function public.review_public_offer_milestone(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer_milestone(uuid, uuid, text, text) to service_role;

create or replace function public.review_public_offer_document(target_id uuid, actor_user uuid, p_decision text, p_reason text default null)
returns void language sql security definer set search_path = pg_catalog, public as $$
  select public.review_public_offer_child('public_offer_documents', target_id, actor_user, p_decision, p_reason);
$$;
revoke all on function public.review_public_offer_document(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer_document(uuid, uuid, text, text) to service_role;

create or replace function public.review_public_offer_risk(target_id uuid, actor_user uuid, p_decision text, p_reason text default null)
returns void language sql security definer set search_path = pg_catalog, public as $$
  select public.review_public_offer_child('public_offer_risks', target_id, actor_user, p_decision, p_reason);
$$;
revoke all on function public.review_public_offer_risk(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer_risk(uuid, uuid, text, text) to service_role;

create or replace function public.review_public_offer_channel(target_id uuid, actor_user uuid, p_decision text, p_reason text default null)
returns void language sql security definer set search_path = pg_catalog, public as $$
  select public.review_public_offer_child('public_offer_participation_channels', target_id, actor_user, p_decision, p_reason);
$$;
revoke all on function public.review_public_offer_channel(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_public_offer_channel(uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 15. Withdrawal functions
-- ---------------------------------------------------------------------------

create or replace function public.withdraw_public_offer(
  target_id uuid,
  actor_user uuid,
  p_reason text
)
returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  act public.public_offers%rowtype;
  waiting record;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not withdraw public offers' using errcode = '42501';
  end if;
  if clean_reason is null then
    raise exception 'Say why this offer is being withdrawn' using errcode = '23514';
  end if;
  if char_length(clean_reason) < 2 or char_length(clean_reason) > 500 or clean_reason ~ '[[:cntrl:]]' then
    raise exception 'The reason must be 2 to 500 characters with no control characters' using errcode = '23514';
  end if;

  select * into act from public.public_offers where id = target_id for update;
  if act.id is null then raise exception 'No such public offer: %', target_id using errcode = '23503'; end if;
  if act.review_status = 'pending' then
    raise exception 'A pending offer was never published; reject it instead' using errcode = '23514';
  end if;
  if act.review_status <> 'approved' then
    raise exception 'Only an approved offer can be withdrawn; this one is %', act.review_status using errcode = '23514';
  end if;

  select id, version into waiting
    from public.public_offers
   where supersedes_id = act.id and review_status = 'pending';
  if waiting.id is not null then
    raise exception 'Version % (%) corrects this one and is pending; reject it first',
      waiting.version, waiting.id using errcode = '23514';
  end if;

  if public.setting_bool('review.require_two_person', false)
     and (actor_user = act.recorded_by or actor_user = act.reviewed_by) then
    raise exception 'Someone other than the recorder or approver must withdraw this' using errcode = '42501';
  end if;

  update public.public_offers
     set review_status = 'withdrawn',
         withdrawn_by = actor_user,
         withdrawn_at = now(),
         withdrawal_reason = clean_reason
   where id = target_id;

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, 'public_offer.withdrawn',
    jsonb_build_object('public_offer_id', target_id, 'reason', clean_reason));
end;
$$;

revoke all on function public.withdraw_public_offer(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_public_offer(uuid, uuid, text) to service_role;

create or replace function public.withdraw_public_offer_child(
  p_table text,
  target_id uuid,
  actor_user uuid,
  p_reason text
)
returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  row_data jsonb;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  waiting record;
begin
  case p_table
    when 'public_offer_milestones' then null;
    when 'public_offer_documents' then null;
    when 'public_offer_risks' then null;
    when 'public_offer_participation_channels' then null;
    else raise exception 'Unknown child table: %', p_table using errcode = '22023';
  end case;

  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not withdraw public offer data' using errcode = '42501';
  end if;
  if clean_reason is null then raise exception 'Say why this row is being withdrawn' using errcode = '23514'; end if;
  if char_length(clean_reason) < 2 or char_length(clean_reason) > 500 or clean_reason ~ '[[:cntrl:]]' then
    raise exception 'The reason must be 2 to 500 characters with no control characters' using errcode = '23514';
  end if;

  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table)
    into row_data using target_id;
  if row_data is null then raise exception 'No such row: %', target_id using errcode = '23503'; end if;
  if row_data ->> 'review_status' = 'pending' then
    raise exception 'A pending row was never published; reject it instead' using errcode = '23514';
  end if;
  if row_data ->> 'review_status' <> 'approved' then
    raise exception 'Only an approved row can be withdrawn; this one is %', row_data ->> 'review_status' using errcode = '23514';
  end if;

  execute format('select id, version from public.%I where supersedes_id = $1 and review_status = ''pending''', p_table)
    into waiting using target_id;
  if waiting.id is not null then
    raise exception 'A pending correction exists; reject it first' using errcode = '23514';
  end if;

  if public.setting_bool('review.require_two_person', false)
     and (actor_user::text = (row_data ->> 'recorded_by') or actor_user::text = (row_data ->> 'reviewed_by')) then
    raise exception 'Someone other than the recorder or approver must withdraw this' using errcode = '42501';
  end if;

  execute format(
    'update public.%I set review_status = ''withdrawn'', withdrawn_by = $1, withdrawn_at = now(), withdrawal_reason = $2 where id = $3',
    p_table
  ) using actor_user, clean_reason, target_id;

  insert into public.audit_logs (actor_user_id, action, details)
  values (actor_user, p_table || '.withdrawn', jsonb_build_object('id', target_id, 'reason', clean_reason));
end;
$$;

revoke all on function public.withdraw_public_offer_child(text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_public_offer_child(text, uuid, uuid, text) to service_role;
