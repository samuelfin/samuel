-- Samuel Terminal — the reader projection for corporate actions.
--
-- Two views. The first (published_corporate_actions) is security_invoker: a
-- corporate action displays only while the RLS policy on corporate_actions
-- admits it, and that policy checks every source licence in the chain. A
-- definer view would compute a net figure from an action whose licence had been
-- switched off, and the derived number would outlive the right to show its
-- inputs. The second (corporate_action_field_sources) is NOT security_invoker —
-- it runs as the view owner — because the chain walk must read superseded rows
-- that RLS hides from authenticated callers. It returns sources only for roots
-- whose head passes corporate_action_is_published(), so the two views agree on
-- which roots appear. Supabase's advisor will flag the owner-run view; the
-- explicit publishability check is the reason it is safe.
--
-- What net_per_share means
-- -----------------------
-- Where the notice stated a net figure, it is a reported figure (rule 4) and
-- net_per_share_basis is 'reported'. Where the notice gave only gross and WHT,
-- SFI derives gross * (1 - wht_rate) and labels it 'derived'. Where either
-- input is null, net is null: a missing gross is unknown, never zero, and a
-- missing WHT is unknown, never assumed to be the statutory 10%.

-- ---------------------------------------------------------------------------
-- 1. The published version of each corporate action
-- ---------------------------------------------------------------------------

create or replace view public.published_corporate_actions
with (security_invoker = true) as
select
  a.id,
  a.root_action_id,
  a.version,
  a.instrument_id,
  a.action_type,
  a.dividend_kind,
  a.period_type,
  a.period_end,
  a.currency,
  a.gross_per_share,
  a.wht_rate,
  a.net_per_share_reported,
  coalesce(
    a.net_per_share_reported,
    case
      when a.gross_per_share is not null and a.wht_rate is not null
      then a.gross_per_share * (1 - a.wht_rate)
    end
  ) as net_per_share,
  case
    when a.net_per_share_reported is not null then 'reported'
    when a.gross_per_share is not null and a.wht_rate is not null then 'derived'
  end as net_per_share_basis,
  a.subscription_price,
  a.ratio_new,
  a.ratio_per_existing,
  a.declared_on,
  a.declared_precision,
  a.qualification_on,
  a.qualification_precision,
  a.closure_on,
  a.closure_precision,
  a.agm_on,
  a.agm_precision,
  a.payment_on,
  a.payment_precision,
  a.rights_open_on,
  a.rights_open_precision,
  a.rights_close_on,
  a.rights_close_precision,
  a.document_id,
  a.source_page,
  a.announcement_id,
  a.source_record_id,
  a.note,
  a.review_status,
  a.withdrawal_reason,
  a.withdrawn_at,
  a.recorded_by,
  a.reviewed_by,
  a.review_self_approved,
  a.created_at
from public.corporate_actions a
where a.review_status in ('approved', 'withdrawn');

-- Single-headedness is enforced by the deferred constraint trigger
-- corporate_actions_one_head (3e.3), not by a unique index here. A unique index
-- would be immediate and would refuse the review function's two-step approval
-- (approve the new version, then move the predecessor to superseded) even though
-- both happen in one transaction. The deferred trigger waits for commit, which
-- is the right time to check.

-- ---------------------------------------------------------------------------
-- 2. Per-field provenance (owner-run view)
-- ---------------------------------------------------------------------------
--
-- Each version after the first carries changed_fields, validated by the diff
-- trigger. A field's citing version is the latest chain version that claims it
-- in changed_fields, or version 1 if no later version claims it. This avoids
-- re-computing the diff from jsonb, where numeric scale differences (2.5 vs
-- 2.50) would produce phantom changes that the diff trigger, which compares
-- typed columns with IS DISTINCT FROM, correctly ignores.
--
-- Only approved-chain versions participate: approved, superseded, withdrawn.
-- A pending or rejected version was never published and never cites. A field
-- still null at the head is excluded: it has no source and reads "Pending
-- verification" (rule 3).
create or replace view public.corporate_action_field_sources as
with chain as (
  select
    a.id,
    a.root_action_id,
    a.version,
    a.review_status,
    a.changed_fields,
    a.document_id,
    a.source_page,
    a.announcement_id,
    a.created_at as cited_at,
    to_jsonb(a) as vals
  from public.corporate_actions a
  where a.review_status in ('approved', 'superseded', 'withdrawn')
),
head as (
  select c.root_action_id, c.version as head_version
    from chain c
   where c.review_status in ('approved', 'withdrawn')
     and public.corporate_action_is_published(c.id)
),
declarable as (
  select unnest(public.corporate_action_declarable_columns()) as col
),
-- For each field, the latest version that declared it changed. Version 1 has no
-- changed_fields (it is the origin), so it never appears here.
field_changes as (
  select
    c.root_action_id,
    f.col as field_name,
    max(c.version) as last_changed_version
  from chain c
  cross join unnest(c.changed_fields) as f(col)
  join head h on h.root_action_id = c.root_action_id
  where c.version <= h.head_version
  group by c.root_action_id, f.col
),
-- For every declarable field at the head, determine its citing version.
-- If a later version changed it, cite that version; otherwise cite version 1.
-- Exclude fields still null at the head (no source, reads "Pending verification").
head_fields as (
  select
    h.root_action_id,
    d.col as field_name,
    hv.vals -> d.col as head_value,
    coalesce(fc.last_changed_version, 1) as from_version
  from head h
  join chain hv on hv.root_action_id = h.root_action_id and hv.version = h.head_version
  cross join declarable d
  left join field_changes fc
    on fc.root_action_id = h.root_action_id
   and fc.field_name = d.col
  where (hv.vals -> d.col) is distinct from 'null'::jsonb
)
select
  hf.root_action_id,
  hf.field_name,
  hf.from_version,
  cv.document_id,
  cv.source_page,
  cv.announcement_id,
  cv.cited_at
from head_fields hf
join chain cv
  on cv.root_action_id = hf.root_action_id
 and cv.version = hf.from_version;

grant select on public.published_corporate_actions to authenticated, service_role;
grant select on public.corporate_action_field_sources to authenticated, service_role;

-- PostgreSQL checks EXECUTE on functions called in a view as the calling user,
-- even for owner-run views (CREATE VIEW docs). The field-sources view calls
-- corporate_action_declarable_columns(), so authenticated needs EXECUTE on it.
-- The function only returns column names — no data leaks.
grant execute on function public.corporate_action_declarable_columns() to authenticated;
