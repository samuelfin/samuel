-- Phase 5: Public front and accounts
-- User profiles, subscription plans, entitlements, watchlists, alerts, notifications.
-- Grants anon select on existing reader/projection views so the public site can
-- read published data without authentication.

-------------------------------------------------------------------------------
-- 1. User profiles
-------------------------------------------------------------------------------

create table if not exists public.user_profiles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar_url  text,
  preferences jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint user_profiles_user_id_key unique (user_id)
);

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
grant select on public.user_profiles to authenticated;
grant update (display_name, avatar_url, preferences) on public.user_profiles to authenticated;

drop policy if exists "Users can read their own profile" on public.user_profiles;
create policy "Users can read their own profile"
  on public.user_profiles for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can update their own profile" on public.user_profiles;
create policy "Users can update their own profile"
  on public.user_profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Auto-create a profile row when a new user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.user_profiles (user_id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)), 120)
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
revoke all on function public.handle_new_user() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 2. Subscription plans
-------------------------------------------------------------------------------

create table if not exists public.subscription_plans (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  description text not null default '',
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.subscription_plans enable row level security;
revoke all on public.subscription_plans from anon, authenticated;
grant select on public.subscription_plans to anon, authenticated;

drop policy if exists "Anyone can read active plans" on public.subscription_plans;
create policy "Anyone can read active plans"
  on public.subscription_plans for select to anon, authenticated
  using (is_active);

-- Seed the free plan.
insert into public.subscription_plans (slug, name, description, sort_order) values
  ('free', 'Free', 'Full access to public data, company profiles, news, IPO centre and methodology. Registration unlocks watchlists and alerts.', 0)
on conflict (slug) do nothing;

-------------------------------------------------------------------------------
-- 3. Subscriptions
-------------------------------------------------------------------------------

create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  plan_id     uuid not null references public.subscription_plans(id),
  status      text not null default 'active'
                check (status in ('active', 'cancelled', 'expired', 'past_due')),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz,
  cancelled_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists subscriptions_user_id_idx on public.subscriptions (user_id);

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

drop policy if exists "Users can read their own subscriptions" on public.subscriptions;
create policy "Users can read their own subscriptions"
  on public.subscriptions for select to authenticated
  using (user_id = auth.uid());

-------------------------------------------------------------------------------
-- 4. Entitlements
-------------------------------------------------------------------------------

create table if not exists public.entitlements (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.subscription_plans(id) on delete cascade,
  feature    text not null,
  quota      int,
  created_at timestamptz not null default now(),
  constraint entitlements_plan_feature_key unique (plan_id, feature)
);

alter table public.entitlements enable row level security;
revoke all on public.entitlements from anon, authenticated;
grant select on public.entitlements to anon, authenticated;

drop policy if exists "Anyone can read entitlements" on public.entitlements;
create policy "Anyone can read entitlements"
  on public.entitlements for select to anon, authenticated
  using (true);

-- Seed free-tier entitlements.
insert into public.entitlements (plan_id, feature, quota)
select p.id, f.feature, f.quota
from public.subscription_plans p
cross join (values
  ('companies',      null::int),
  ('financials',     null),
  ('news',           null),
  ('ipo',            null),
  ('methodology',    null),
  ('corrections',    null),
  ('research',       null),
  ('watchlists',     3),
  ('alerts',         5),
  ('watchlist_items', 20),
  ('saved_reports',  10),
  ('exports',        0)
) as f(feature, quota)
where p.slug = 'free'
on conflict (plan_id, feature) do nothing;

-------------------------------------------------------------------------------
-- 5. user_tier function
-------------------------------------------------------------------------------

create or replace function public.user_tier(uid uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when auth.uid() is distinct from uid then null else coalesce(
    (select sp.slug
     from public.subscriptions s
     join public.subscription_plans sp on sp.id = s.plan_id
     where s.user_id = uid and s.status = 'active' and s.cancelled_at is null
       and (s.expires_at is null or s.expires_at > now()) and sp.is_active
     order by sp.sort_order desc limit 1),
    'free') end;
$$;

revoke all on function public.user_tier(uuid) from public, anon, authenticated;
grant execute on function public.user_tier(uuid) to authenticated;

-------------------------------------------------------------------------------
-- 6. check_entitlement function
-------------------------------------------------------------------------------

create or replace function public.check_entitlement(uid uuid, feat text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not distinct from uid and exists(
    select 1
    from public.entitlements e
    join public.subscription_plans sp on sp.id = e.plan_id
    where sp.slug = public.user_tier(uid)
      and e.feature = feat
      and (e.quota is null or e.quota > 0)
  );
$$;

revoke all on function public.check_entitlement(uuid, text) from public, anon, authenticated;
grant execute on function public.check_entitlement(uuid, text) to authenticated;

create or replace function public.entitlement_quota(uid uuid, feat text)
returns int
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.quota
  from public.entitlements e
  join public.subscription_plans sp on sp.id = e.plan_id
  where auth.uid() is not distinct from uid
    and sp.slug = public.user_tier(uid)
    and e.feature = feat
  limit 1;
$$;

revoke all on function public.entitlement_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.entitlement_quota(uuid, text) to authenticated;

-------------------------------------------------------------------------------
-- 7. Watchlists
-------------------------------------------------------------------------------

create table if not exists public.watchlists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null default 'My watchlist',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists watchlists_user_id_idx on public.watchlists (user_id);

alter table public.watchlists enable row level security;
revoke all on public.watchlists from anon, authenticated;
grant select, insert, update, delete on public.watchlists to authenticated;

drop policy if exists "Users own their watchlists" on public.watchlists;
drop policy if exists "Users can create watchlists" on public.watchlists;
drop policy if exists "Users can update their watchlists" on public.watchlists;
drop policy if exists "Users can delete their watchlists" on public.watchlists;
create policy "Users own their watchlists"
  on public.watchlists for select to authenticated
  using (user_id = auth.uid());

create policy "Users can create watchlists"
  on public.watchlists for insert to authenticated
  with check (user_id = auth.uid());

create policy "Users can update their watchlists"
  on public.watchlists for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Users can delete their watchlists"
  on public.watchlists for delete to authenticated
  using (user_id = auth.uid());

create table if not exists public.watchlist_items (
  id           uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists(id) on delete cascade,
  company_id   uuid not null references public.companies(id),
  added_at     timestamptz not null default now(),
  constraint watchlist_items_watchlist_company_key unique (watchlist_id, company_id)
);

create index if not exists watchlist_items_watchlist_id_idx on public.watchlist_items (watchlist_id);

alter table public.watchlist_items enable row level security;
revoke all on public.watchlist_items from anon, authenticated;
grant select, insert, delete on public.watchlist_items to authenticated;

drop policy if exists "Users own their watchlist items" on public.watchlist_items;
drop policy if exists "Users can add items to their watchlists" on public.watchlist_items;
drop policy if exists "Users can remove items from their watchlists" on public.watchlist_items;
create policy "Users own their watchlist items"
  on public.watchlist_items for select to authenticated
  using (exists(
    select 1 from public.watchlists w
    where w.id = watchlist_id and w.user_id = auth.uid()
  ));

create policy "Users can add items to their watchlists"
  on public.watchlist_items for insert to authenticated
  with check (exists(
    select 1 from public.watchlists w
    where w.id = watchlist_id and w.user_id = auth.uid()
  ));

create policy "Users can remove items from their watchlists"
  on public.watchlist_items for delete to authenticated
  using (exists(
    select 1 from public.watchlists w
    where w.id = watchlist_id and w.user_id = auth.uid()
  ));

-------------------------------------------------------------------------------
-- 8. Alerts
-------------------------------------------------------------------------------

create table if not exists public.alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  alert_type  text not null
                check (alert_type in ('price', 'announcement', 'filing', 'corporate_action', 'ipo')),
  target_type text not null
                check (target_type in ('company', 'sector', 'index')),
  target_id   uuid,
  target_name text not null default '',
  condition   jsonb not null default '{}'::jsonb,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists alerts_user_id_idx on public.alerts (user_id);

alter table public.alerts enable row level security;
revoke all on public.alerts from anon, authenticated;
grant select, insert, update, delete on public.alerts to authenticated;

drop policy if exists "Users own their alerts" on public.alerts;
drop policy if exists "Users can create alerts" on public.alerts;
drop policy if exists "Users can update their alerts" on public.alerts;
drop policy if exists "Users can delete their alerts" on public.alerts;
create policy "Users own their alerts"
  on public.alerts for select to authenticated
  using (user_id = auth.uid());

create policy "Users can create alerts"
  on public.alerts for insert to authenticated
  with check (user_id = auth.uid());

create policy "Users can update their alerts"
  on public.alerts for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Users can delete their alerts"
  on public.alerts for delete to authenticated
  using (user_id = auth.uid());

-------------------------------------------------------------------------------
-- 9. Notifications
-------------------------------------------------------------------------------

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  alert_id   uuid references public.alerts(id) on delete set null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  channel    text not null default 'email'
               check (channel in ('email', 'in_app', 'push')),
  subject    text not null default '',
  body       text not null default '',
  status     text not null default 'pending'
               check (status in ('pending', 'sent', 'failed', 'read')),
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_id_idx on public.notifications (user_id);
create index if not exists notifications_alert_id_idx on public.notifications (alert_id);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (status) on public.notifications to authenticated;

drop policy if exists "Users can read their notifications" on public.notifications;
drop policy if exists "Users can mark their notifications as read" on public.notifications;
create policy "Users can read their notifications"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());

create policy "Users can mark their notifications as read"
  on public.notifications for update to authenticated
  using (user_id = auth.uid() and status = 'sent')
  with check (user_id = auth.uid() and status = 'read');

-------------------------------------------------------------------------------
-- 10. Saved report links
-------------------------------------------------------------------------------

create table if not exists public.saved_reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 160),
  report_path text not null check (left(report_path, 10) = '/terminal/' and position('//' in report_path) = 0),
  created_at  timestamptz not null default now()
);
create index if not exists saved_reports_user_id_idx on public.saved_reports (user_id, created_at desc);
alter table public.saved_reports enable row level security;
revoke all on public.saved_reports from anon, authenticated;
grant select, insert, delete on public.saved_reports to authenticated;
drop policy if exists "Users own their saved reports" on public.saved_reports;
drop policy if exists "Users can save their reports" on public.saved_reports;
drop policy if exists "Users can remove saved reports" on public.saved_reports;
create policy "Users own their saved reports" on public.saved_reports for select to authenticated using (user_id = auth.uid());
create policy "Users can save their reports" on public.saved_reports for insert to authenticated with check (user_id = auth.uid());
create policy "Users can remove saved reports" on public.saved_reports for delete to authenticated using (user_id = auth.uid());

-------------------------------------------------------------------------------
-- 10. Database-enforced free-tier quotas
-------------------------------------------------------------------------------

create or replace function public.enforce_workspace_quota()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor uuid := auth.uid();
  feature_name text;
  limit_value int;
  used_count bigint;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  if tg_table_name = 'watchlists' then
    feature_name := 'watchlists';
    select count(*) into used_count from public.watchlists w where w.user_id = actor;
  elsif tg_table_name = 'watchlist_items' then
    feature_name := 'watchlist_items';
    select count(*) into used_count
      from public.watchlist_items wi join public.watchlists w on w.id = wi.watchlist_id
      where w.user_id = actor;
  elsif tg_table_name = 'alerts' then
    feature_name := 'alerts';
    select count(*) into used_count from public.alerts a where a.user_id = actor;
  elsif tg_table_name = 'saved_reports' then
    feature_name := 'saved_reports';
    select count(*) into used_count from public.saved_reports r where r.user_id = actor;
  else
    raise exception 'Unsupported quota table' using errcode = '22023';
  end if;

  if not public.check_entitlement(actor, feature_name) then
    raise exception 'This account has no entitlement for %', feature_name using errcode = '42501';
  end if;
  limit_value := public.entitlement_quota(actor, feature_name);
  if limit_value is not null and used_count >= limit_value then
    raise exception 'The account quota for % has been reached', feature_name using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_workspace_quota() from public, anon, authenticated;
grant execute on function public.enforce_workspace_quota() to authenticated;
drop trigger if exists watchlists_quota_guard on public.watchlists;
drop trigger if exists watchlist_items_quota_guard on public.watchlist_items;
drop trigger if exists alerts_quota_guard on public.alerts;
drop trigger if exists saved_reports_quota_guard on public.saved_reports;
drop trigger if exists watchlists_set_updated_at on public.watchlists;
drop trigger if exists alerts_set_updated_at on public.alerts;
create trigger watchlists_quota_guard before insert on public.watchlists
  for each row execute function public.enforce_workspace_quota();
create trigger watchlist_items_quota_guard before insert on public.watchlist_items
  for each row execute function public.enforce_workspace_quota();
create trigger alerts_quota_guard before insert on public.alerts
  for each row execute function public.enforce_workspace_quota();
create trigger saved_reports_quota_guard before insert on public.saved_reports
  for each row execute function public.enforce_workspace_quota();
create trigger watchlists_set_updated_at before update on public.watchlists
  for each row execute function public.set_updated_at();
create trigger alerts_set_updated_at before update on public.alerts
  for each row execute function public.set_updated_at();

-------------------------------------------------------------------------------
-- 11. Anonymous published-data access
--
-- Keep this deliberately narrow: the public pages query only approved companies,
-- published/withdrawn announcements and editorial, and published offers. Never
-- grant anon access to desk/history tables or platform settings.
-------------------------------------------------------------------------------

-- Company directory and its sector label.
grant select (id, name, slug, sector_id, listing_status) on public.companies to anon;
grant select (id, name) on public.sectors to anon;
drop policy if exists "Anonymous readers see approved companies" on public.companies;
drop policy if exists "Anonymous readers see sectors" on public.sectors;
drop policy if exists "Anonymous readers see live announcements" on public.announcements;
drop policy if exists "Anonymous readers see live editorial" on public.editorial_items;
drop policy if exists "Anonymous readers see economic series definitions" on public.economic_series;
drop policy if exists "Anonymous readers see displayable approved economic observations" on public.economic_observations;
drop policy if exists "Anonymous readers see displayable observation sources" on public.source_records;
drop policy if exists "Anonymous readers see displayable cited documents" on public.documents;
drop policy if exists "Anonymous readers see citations of live editorial" on public.editorial_citations;
drop policy if exists "Anonymous readers see published offers" on public.public_offers;
create policy "Anonymous readers see approved companies"
  on public.companies for select to anon using (review_status = 'approved');
create policy "Anonymous readers see sectors"
  on public.sectors for select to anon using (true);

-- Published announcements and editorial, including visible withdrawals.
grant select (id, company_id, headline, summary, source_uri, announced_at, status, correction_reason, withdrawal_reason) on public.announcements to anon;
create policy "Anonymous readers see live announcements"
  on public.announcements for select to anon using (status in ('published', 'withdrawn'));
grant select (id, slug, title, standfirst, body_text, kind, status, correction_reason, withdrawal_reason, published_at, ai_assisted) on public.editorial_items to anon;
create policy "Anonymous readers see live editorial"
  on public.editorial_items for select to anon using (status in ('published', 'withdrawn'));

-- Approved macro observations are public only where source rights allow display.
-- Limit privileges to reader fields; raw provider payloads remain private.
grant select (id, provider_id, name, unit, magnitude, frequency, definition, caveat) on public.economic_series to anon;
create policy "Anonymous readers see economic series definitions"
  on public.economic_series for select to anon using (true);
grant select (id, series_id, period_start, period_end, value, published_at, source_record_id, version, correction_reason, review_status) on public.economic_observations to anon;
create policy "Anonymous readers see displayable approved economic observations"
  on public.economic_observations for select to anon using (
    review_status = 'approved' and public.is_displayable_source(source_record_id)
  );
grant select (id, document_id, source_uri, source_page, retrieved_at, published_at) on public.source_records to anon;
create policy "Anonymous readers see displayable observation sources"
  on public.source_records for select to anon using (
    public.is_displayable_source(id) and (source_uri is not null or document_id is not null)
  );
grant execute on function public.is_displayable_source(uuid) to anon;
grant select (id, title, source_uri, review_status, licence_class) on public.documents to anon;
create policy "Anonymous readers see displayable cited documents"
  on public.documents for select to anon using (
    review_status = 'approved' and licence_class <> 'unverified' and source_uri is not null
  );

create or replace view public.reader_economic_observations
with (security_invoker = true) as
select
  o.id,
  o.series_id,
  s.provider_id,
  s.name as series_name,
  s.unit,
  s.magnitude,
  s.definition,
  s.caveat,
  o.period_start,
  o.period_end,
  o.value::text as value,
  o.published_at,
  sr.retrieved_at,
  sr.source_page,
  coalesce(sr.source_uri, d.source_uri) as source_uri,
  coalesce(d.title, s.name) as source_title,
  o.version,
  o.correction_reason
from public.economic_observations o
join public.economic_series s on s.id = o.series_id
join public.source_records sr on sr.id = o.source_record_id
left join public.documents d on d.id = sr.document_id
where o.review_status = 'approved'
  and public.is_displayable_source(o.source_record_id)
  and coalesce(sr.source_uri, d.source_uri) is not null;
grant select on public.reader_economic_observations to anon, authenticated;

grant select (id, item_id, claim, document_id, announcement_id, source_page) on public.editorial_citations to anon;
create policy "Anonymous readers see citations of live editorial"
  on public.editorial_citations for select to anon using (public.editorial_item_is_live(item_id));

grant execute on function public.editorial_item_is_live(uuid) to anon;

-- The IPO page reads the security-invoker projection. Its row policy repeats the
-- publication predicate; the view itself cannot reveal a pending offer.
grant select (id, root_offer_id, version, company_id, offer_type, security_type, offer_name,
  price_low, price_high, price_fixed, price_currency, units_offered, min_application_units,
  min_application_value, expected_proceeds_low, expected_proceeds_high, proceeds_currency,
  post_listing_status, note, document_id, source_page, source_record_id, review_status,
  withdrawal_reason, withdrawn_at, recorded_by, reviewed_by, review_self_approved, created_at)
  on public.public_offers to anon;
grant select on public.reader_public_offers to anon;
create policy "Anonymous readers see published offers"
  on public.public_offers for select to anon using (public.public_offer_is_published(id));
grant execute on function public.public_offer_is_published(uuid) to anon;
