-- Samuel Terminal — reader projection views for public offers.
--
-- Five views, all security_invoker: each runs as the calling user, so the RLS
-- policies on the base tables (which check public_offer_is_published and
-- public_offer_channel_is_visible) enforce the published predicates. The views
-- add column projection and status filtering for defence in depth.
--
-- The channels view filters to approved-only (not withdrawn) because a
-- withdrawn channel should not appear in the reader surface even though the
-- base-table RLS allows withdrawn rows for audit trail visibility by staff.

-- ---------------------------------------------------------------------------
-- 1. Reader view: published public offers
-- ---------------------------------------------------------------------------

create or replace view public.reader_public_offers
with (security_invoker = true) as
select
  o.id,
  o.root_offer_id,
  o.version,
  o.company_id,
  o.offer_type,
  o.security_type,
  o.offer_name,
  o.price_low,
  o.price_high,
  o.price_fixed,
  o.price_currency,
  o.units_offered,
  o.min_application_units,
  o.min_application_value,
  o.expected_proceeds_low,
  o.expected_proceeds_high,
  o.proceeds_currency,
  o.post_listing_status,
  o.note,
  o.document_id,
  o.source_page,
  o.source_record_id,
  o.review_status,
  o.withdrawal_reason,
  o.withdrawn_at,
  o.recorded_by,
  o.reviewed_by,
  o.review_self_approved,
  o.created_at
from public.public_offers o
where o.review_status in ('approved', 'withdrawn');

-- ---------------------------------------------------------------------------
-- 2. Reader view: published offer milestones
-- ---------------------------------------------------------------------------

create or replace view public.reader_public_offer_milestones
with (security_invoker = true) as
select
  m.id,
  m.offer_id,
  m.milestone_type,
  m.on_date,
  m.date_precision,
  m.note,
  m.document_id,
  m.source_page,
  m.source_record_id,
  m.root_milestone_id,
  m.version,
  m.review_status,
  m.withdrawal_reason,
  m.withdrawn_at,
  m.recorded_by,
  m.reviewed_by,
  m.review_self_approved,
  m.created_at
from public.public_offer_milestones m
where m.review_status in ('approved', 'withdrawn');

-- ---------------------------------------------------------------------------
-- 3. Reader view: published offer documents
-- ---------------------------------------------------------------------------

create or replace view public.reader_public_offer_documents
with (security_invoker = true) as
select
  d.id,
  d.offer_id,
  d.document_id,
  d.role,
  d.note,
  d.source_record_id,
  d.root_offer_doc_id,
  d.version,
  d.review_status,
  d.withdrawal_reason,
  d.withdrawn_at,
  d.recorded_by,
  d.reviewed_by,
  d.review_self_approved,
  d.created_at
from public.public_offer_documents d
where d.review_status in ('approved', 'withdrawn');

-- ---------------------------------------------------------------------------
-- 4. Reader view: published offer risks
-- ---------------------------------------------------------------------------

create or replace view public.reader_public_offer_risks
with (security_invoker = true) as
select
  r.id,
  r.offer_id,
  r.risk_category,
  r.risk_summary,
  r.document_id,
  r.source_page,
  r.source_record_id,
  r.note,
  r.root_risk_id,
  r.version,
  r.review_status,
  r.withdrawal_reason,
  r.withdrawn_at,
  r.recorded_by,
  r.reviewed_by,
  r.review_self_approved,
  r.created_at
from public.public_offer_risks r
where r.review_status in ('approved', 'withdrawn');

-- ---------------------------------------------------------------------------
-- 5. Reader view: published offer participation channels
-- ---------------------------------------------------------------------------
-- Only approved channels (not withdrawn): a withdrawn channel should not
-- appear in the reader surface. The base-table RLS policy already checks
-- public_offer_channel_is_visible (which requires the settings switch to be
-- on) and is_displayable_source on the child's own cited source.

create or replace view public.reader_public_offer_channels
with (security_invoker = true) as
select
  c.id,
  c.offer_id,
  c.channel_name,
  c.channel_type,
  c.link,
  c.evidence_document_id,
  c.evidence_page,
  c.note,
  c.source_record_id,
  c.root_channel_id,
  c.version,
  c.review_status,
  c.recorded_by,
  c.reviewed_by,
  c.review_self_approved,
  c.created_at
from public.public_offer_participation_channels c
where c.review_status = 'approved';

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------

grant select on public.reader_public_offers to authenticated, service_role;
grant select on public.reader_public_offer_milestones to authenticated, service_role;
grant select on public.reader_public_offer_documents to authenticated, service_role;
grant select on public.reader_public_offer_risks to authenticated, service_role;
grant select on public.reader_public_offer_channels to authenticated, service_role;
