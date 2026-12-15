-- Phase 5: manually maintained economic event calendar.
-- Events enter as pending. Only the review RPC can publish them. Corrections
-- are new versions and the reader view exposes only the current approved head.

create table if not exists public.economic_calendar_events (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  version integer not null check (version > 0),
  supersedes_id uuid references public.economic_calendar_events(id),
  event_type text not null check (event_type in ('mpc', 'nbs_release', 'auction', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 240),
  scheduled_at timestamptz not null,
  event_status text not null default 'scheduled' check (event_status in ('scheduled', 'cancelled')),
  source_title text not null check (char_length(btrim(source_title)) between 1 and 240),
  source_uri text not null check (source_uri ~ '^https?://'),
  source_page integer check (source_page is null or source_page > 0),
  source_checked_at timestamptz not null,
  notes text check (notes is null or char_length(notes) <= 2000),
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'superseded')),
  -- Keep actor identifiers as immutable historical evidence if an account is removed.
  recorded_by uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,
  correction_reason text check (correction_reason is null or char_length(btrim(correction_reason)) between 1 and 1000),
  created_at timestamptz not null default now(),
  unique(event_id, version),
  check ((version = 1 and supersedes_id is null) or (version > 1 and supersedes_id is not null and correction_reason is not null)),
  check ((review_status in ('approved', 'rejected', 'superseded')) = (reviewed_at is not null))
);

create unique index if not exists economic_calendar_one_pending_version
  on public.economic_calendar_events(event_id) where review_status = 'pending';
create index if not exists economic_calendar_schedule_idx
  on public.economic_calendar_events(scheduled_at) where review_status = 'approved';

create table if not exists public.economic_calendar_audit (
  id bigint generated always as identity primary key,
  event_row_id uuid not null references public.economic_calendar_events(id),
  actor_user uuid,
  action text not null check (action in ('recorded', 'approved', 'rejected', 'superseded')),
  reason text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);

create or replace function public.guard_economic_calendar_event()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Calendar entries are never deleted' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if (new.id, new.event_id, new.version, new.supersedes_id, new.event_type, new.title,
        new.scheduled_at, new.event_status, new.source_title, new.source_uri, new.source_page,
        new.source_checked_at, new.notes, new.recorded_by, new.created_at)
       is distinct from
       (old.id, old.event_id, old.version, old.supersedes_id, old.event_type, old.title,
        old.scheduled_at, old.event_status, old.source_title, old.source_uri, old.source_page,
        old.source_checked_at, old.notes, old.recorded_by, old.created_at) then
      raise exception 'Calendar entry content is immutable; record a new version' using errcode = '23514';
    end if;
    if coalesce(current_setting('sfi.calendar_write', true), '') <> '1'
       or not (
         (old.review_status = 'pending' and new.review_status in ('approved', 'rejected'))
         or (old.review_status = 'approved' and new.review_status = 'superseded')
       ) then
      raise exception 'Use the calendar review function to change review status' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists economic_calendar_guard on public.economic_calendar_events;
create trigger economic_calendar_guard before update or delete on public.economic_calendar_events
for each row execute function public.guard_economic_calendar_event();

create or replace function public.guard_economic_calendar_audit()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  raise exception 'Calendar audit records are append-only' using errcode = '42501';
end;
$$;
drop trigger if exists economic_calendar_audit_immutable on public.economic_calendar_audit;
create trigger economic_calendar_audit_immutable before update or delete on public.economic_calendar_audit
for each row execute function public.guard_economic_calendar_audit();

create or replace function public.record_economic_calendar_event(
  actor_user uuid, p_event_type text, p_title text, p_scheduled_at timestamptz,
  p_source_title text, p_source_uri text, p_source_page integer,
  p_source_checked_at timestamptz, p_notes text default null,
  p_event_id uuid default null, p_supersedes_id uuid default null,
  p_event_status text default 'scheduled', p_correction_reason text default null
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  new_event uuid;
  root_id uuid;
  next_version integer := 1;
begin
  if not exists (select 1 from public.platform_admins where user_id = actor_user)
     and not exists (select 1 from public.platform_staff where user_id = actor_user and role in ('analyst', 'editor')) then
    raise exception 'Actor may not record calendar events' using errcode = '42501';
  end if;
  if p_event_type not in ('mpc', 'nbs_release', 'auction', 'other')
     or p_event_status not in ('scheduled', 'cancelled')
     or btrim(coalesce(p_source_uri, '')) !~ '^https?://'
     or p_source_checked_at is null then
    raise exception 'Calendar entry needs a valid category, source URL and source check time' using errcode = '23514';
  end if;
  if p_source_checked_at > now() + interval '5 minutes' then
    raise exception 'Source check time cannot be in the future' using errcode = '23514';
  end if;
  if p_supersedes_id is not null then
    select event_id, version into root_id, next_version
      from public.economic_calendar_events where id = p_supersedes_id and review_status = 'approved' for update;
    if root_id is null or p_event_id is distinct from root_id or btrim(coalesce(p_correction_reason, '')) = '' then
      raise exception 'A correction must name a current approved entry and explain the change' using errcode = '23514';
    end if;
    next_version := next_version + 1;
  else
    root_id := coalesce(p_event_id, gen_random_uuid());
    if p_event_id is not null then
      raise exception 'A new calendar entry cannot choose an existing event id' using errcode = '23514';
    end if;
  end if;
  insert into public.economic_calendar_events (
    event_id, version, supersedes_id, event_type, title, scheduled_at, event_status,
    source_title, source_uri, source_page, source_checked_at, notes, recorded_by, correction_reason
  ) values (
    root_id, next_version, p_supersedes_id, p_event_type, btrim(p_title), p_scheduled_at, p_event_status,
    btrim(p_source_title), p_source_uri, p_source_page, p_source_checked_at, nullif(btrim(p_notes), ''), actor_user, nullif(btrim(p_correction_reason), '')
  ) returning id into new_event;
  insert into public.economic_calendar_audit(event_row_id, actor_user, action)
  values (new_event, actor_user, 'recorded');
  return new_event;
end;
$$;

create or replace function public.review_economic_calendar_event(
  actor_user uuid, target_event uuid, decision text, reason text default null
)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  target public.economic_calendar_events%rowtype;
begin
  if not exists (select 1 from public.platform_admins where user_id = actor_user)
     and not exists (select 1 from public.platform_staff where user_id = actor_user and role in ('analyst', 'editor')) then
    raise exception 'Actor may not review calendar events' using errcode = '42501';
  end if;
  if decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject' using errcode = '23514';
  end if;
  select * into target from public.economic_calendar_events where id = target_event for update;
  if target.id is null or target.review_status <> 'pending' then
    raise exception 'Only a pending calendar entry can be reviewed' using errcode = '23514';
  end if;
  if decision = 'rejected' and btrim(coalesce(reason, '')) = '' then
    raise exception 'A rejection needs a reason' using errcode = '23514';
  end if;
  if char_length(coalesce(reason, '')) > 1000 then
    raise exception 'Review reason must be 1000 characters or fewer' using errcode = '23514';
  end if;
  perform set_config('sfi.calendar_write', '1', true);
  if decision = 'approved' and target.supersedes_id is not null then
    update public.economic_calendar_events set review_status = 'superseded', reviewed_by = actor_user,
      reviewed_at = now(), review_self_approved = (recorded_by = actor_user)
      where id = target.supersedes_id and review_status = 'approved';
    insert into public.economic_calendar_audit(event_row_id, actor_user, action, reason)
      values (target.supersedes_id, actor_user, 'superseded', target.correction_reason);
  end if;
  update public.economic_calendar_events set review_status = decision, reviewed_by = actor_user,
    reviewed_at = now(), review_self_approved = (recorded_by = actor_user)
    where id = target_event;
  perform set_config('sfi.calendar_write', '0', true);
  insert into public.economic_calendar_audit(event_row_id, actor_user, action, reason)
    values (target_event, actor_user, decision, case when decision = 'rejected' then reason else null end);
end;
$$;

create or replace view public.reader_economic_calendar with (security_invoker = true) as
select id, event_id, version, event_type, title, scheduled_at, event_status,
       source_title, source_uri, source_page, source_checked_at, notes, correction_reason,
       review_self_approved
from public.economic_calendar_events
where review_status = 'approved';

alter table public.economic_calendar_events enable row level security;
alter table public.economic_calendar_audit enable row level security;
drop policy if exists "Staff review economic calendar" on public.economic_calendar_events;
drop policy if exists "Anonymous readers see approved calendar events" on public.economic_calendar_events;
create policy "Anonymous readers see approved calendar events" on public.economic_calendar_events
  for select to anon using (review_status = 'approved');
create policy "Staff review economic calendar" on public.economic_calendar_events
  for select to authenticated using (
    review_status = 'approved' or public.is_platform_admin()
    or public.has_staff_role(array['analyst', 'editor'])
  );
drop policy if exists "Staff read calendar audit" on public.economic_calendar_audit;
create policy "Staff read calendar audit" on public.economic_calendar_audit
  for select to authenticated using (
    public.is_platform_admin() or public.has_staff_role(array['analyst', 'editor'])
  );

revoke all on public.economic_calendar_events, public.economic_calendar_audit from anon, authenticated;
grant select (id, event_id, version, event_type, title, scheduled_at, event_status,
              source_title, source_uri, source_page, source_checked_at, notes, correction_reason,
              review_status, review_self_approved) on public.economic_calendar_events to anon;
grant select (id, event_id, version, event_type, title, scheduled_at, event_status,
              source_title, source_uri, source_page, source_checked_at, notes, correction_reason,
              review_status, review_self_approved) on public.economic_calendar_events to authenticated;
grant select on public.economic_calendar_audit to authenticated;
grant select on public.economic_calendar_events, public.economic_calendar_audit to service_role;
grant select on public.reader_economic_calendar to anon, authenticated;
revoke all on function public.record_economic_calendar_event(uuid,text,text,timestamptz,text,text,integer,timestamptz,text,uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.review_economic_calendar_event(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_economic_calendar_event(uuid,text,text,timestamptz,text,text,integer,timestamptz,text,uuid,uuid,text,text) to service_role;
grant execute on function public.review_economic_calendar_event(uuid,uuid,text,text) to service_role;
