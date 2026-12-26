-- Candidates reference an immutable original. Never grant the collector publication rights.
create table public.domestic_candidates (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.source_records,
  series_id text not null references public.economic_series,
  page_number integer not null check(page_number > 0),
  period_start date not null, period_end date not null check(period_end >= period_start),
  reported text not null check(reported ~ '^-?[0-9]{1,24}(\.[0-9]{1,16})?$'),
  released timestamptz not null,
  submitted_by uuid not null references auth.users,
  created_at timestamptz not null default now(),
  unique(source_id,series_id,period_start,period_end,reported,page_number,released)
);
create table public.domestic_decisions (
  candidate_id uuid primary key references public.domestic_candidates,
  reviewer uuid not null references auth.users,
  decision text not null check(decision in ('approve','reject')),
  reason text not null check(length(trim(reason)) between 3 and 1000),
  self_reviewed boolean not null,
  observation_id bigint references public.economic_observations,
  created_at timestamptz not null default now()
);
alter table public.domestic_candidates enable row level security;
alter table public.domestic_decisions enable row level security;
revoke all on public.domestic_candidates, public.domestic_decisions from public,anon,authenticated,service_role;
grant select on public.domestic_candidates, public.domestic_decisions to service_role;

create function public.domestic_desk(p_actor uuid,p_action text,p_fields jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  c public.domestic_candidates%rowtype;
  src public.source_records%rowtype;
  s public.economic_series%rowtype;
  prior public.economic_observations%rowtype;
  evidence uuid; obs bigint; self_check boolean; reason text := trim(p_fields->>'reason');
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if p_action='propose' then
    c.source_id := (p_fields->>'source')::uuid;
    c.series_id := p_fields->>'series';
    c.page_number := (p_fields->>'page')::int;
    c.period_start := (p_fields->>'start')::date;
    c.period_end := (p_fields->>'end')::date;
    c.released := (p_fields->>'released')::timestamptz;
    c.reported := p_fields->>'reported';
  elsif p_action in ('approve','reject') then
    select * into strict c from public.domestic_candidates where id=(p_fields->>'id')::uuid for update;
    if exists(select from public.domestic_decisions where candidate_id=c.id) then raise exception 'Already reviewed'; end if;
    self_check := c.submitted_by=p_actor;
    if self_check and not public.setting_bool('domestic.allow_self_review',true) then
      raise exception 'Second reviewer required' using errcode='42501';
    end if;
  else raise exception 'Invalid action'; end if;

  if p_action <> 'reject' then
    select * into strict s from public.economic_series where id=c.series_id and id in
      ('usdngn-official','mpr','fx-reserves-gross','cpi-headline-yoy','cpi-food-yoy','gdp-real-growth-yoy','crude-oil-production');
    select r.* into strict src from public.source_records r
      join public.documents d on d.id=r.document_id and d.provider_id=s.provider_id
      join public.datasets ds on ds.id=r.dataset_id and ds.provider_id=s.provider_id
      where r.id=c.source_id and d.review_status='approved' and d.licence_class <> 'unverified'
      and r.content_sha256=d.sha256 and r.source_uri=d.source_uri
      and r.source_uri ~ ('^https://([a-z0-9-]+\.)*' || case s.provider_id
        when 'cbn' then 'cbn\.gov\.ng' when 'nuprc' then 'nuprc\.gov\.ng'
        when 'nbs' then 'nigerianstat\.gov\.ng' end || '(/|$)')
      and r.retrieved_at <= now() and c.released <= r.retrieved_at
      and public.is_displayable_source(r.id) for share of d,ds;
    if c.period_end > (c.released at time zone 'Africa/Lagos')::date
       or (s.frequency in ('daily','per_event') and c.period_start<>c.period_end)
       or (s.frequency='monthly' and (extract(day from c.period_start)<>1 or c.period_end<>c.period_start+interval '1 month -1 day'))
       or (s.frequency='quarterly' and (date_trunc('quarter',c.period_start::timestamp)<>c.period_start or c.period_end<>c.period_start+interval '3 months -1 day'))
       or (s.id='usdngn-official' and c.reported::numeric<=0) then raise exception 'Invalid period or rate'; end if;
  end if;
  if p_action='propose' then
    insert into public.domestic_candidates(source_id,series_id,page_number,period_start,period_end,reported,released,submitted_by)
      values(c.source_id,c.series_id,c.page_number,c.period_start,c.period_end,c.reported,c.released,p_actor)
      returning id into c.id;
  else
    if p_action='approve' then
      perform pg_advisory_xact_lock(hashtext(c.series_id));
      select * into prior from public.economic_observations where series_id=c.series_id
        and period_start=c.period_start and period_end=c.period_end and review_status='approved'
        order by version desc limit 1;
      if prior.value=c.reported::numeric or prior.published_at>c.released then raise exception 'Duplicate or older release'; end if;
      insert into public.source_records(dataset_id,document_id,source_uri,source_page,retrieved_at,published_at,content_sha256)
        values(src.dataset_id,src.document_id,src.source_uri,c.page_number,src.retrieved_at,c.released,
          encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex')) returning id into evidence;
      insert into public.economic_observations(series_id,period_start,period_end,value,published_at,source_record_id,version,supersedes_id,correction_reason)
        values(c.series_id,c.period_start,c.period_end,c.reported::numeric,c.released,evidence,
          coalesce(prior.version,0)+1,prior.id,case when prior.id is not null then reason end) returning id into obs;
      update public.economic_observations set review_status='approved',reviewed_at=now(),reviewed_by=p_actor where id=obs;
    end if;
    insert into public.domestic_decisions(candidate_id,reviewer,decision,reason,self_reviewed,observation_id)
      values(c.id,p_actor,p_action,reason,self_check,obs);
  end if;
  insert into public.audit_logs(actor_user_id,action,details)
    values(p_actor,'domestic.'||p_action,jsonb_build_object('candidate',c.id,'self_reviewed',self_check,'observation',obs));
  return c.id;
end $$;
revoke all on function public.domestic_desk(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.domestic_desk(uuid,text,jsonb) to service_role;
insert into public.platform_settings(key,value,description) values
  ('domestic.allow_self_review','true','Permit recorded self-review of domestic economic observations.')
  on conflict do nothing;
