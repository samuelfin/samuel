-- Samuel Terminal — an instrument's identity is checked by a person, and the
-- check is recorded.
--
-- Phase 3e keys dividends and corporate actions on an instrument, so every one of
-- them is a published claim about whichever company the ticker resolves to. A
-- wrong ticker is a wrong company, and nothing here recorded that anybody had
-- checked.
--
-- What exists is not that. review_company approves a company's equity instrument
-- along with it — deliberately, so a reader who can see a company can also reach
-- its symbol — but it records only "approved". upsert_company_profile takes no
-- document, and company_profile_versions carries no source columns, so the
-- ticker was never tied to the NGX directory or to any filing. An approval
-- that says only "approved" is an unsourced claim, and the one thing this
-- register does not do is publish those.
--
-- So verification sits BESIDE approval and does not redefine it.
-- review_status = 'approved' keeps its meaning (a reader may reach this symbol);
-- the new verified_* columns carry a different one (a person checked this
-- identity against a source, and when). The cascade is untouched, and so is every
-- phase-3a test. The gate that matters goes on the corporate action itself, whose
-- published predicate will require the instrument to be both approved and
-- verified.
--
-- Deliberately NOT here: any CHECK that ties review_status to the evidence. The
-- cascade writes 'approved' with none and is entitled to, so such a CHECK would
-- make the next company approval fail with a constraint violation. The CHECKs
-- below shape what is recorded; verify_instrument enforces that evidence exists.
--
-- Deliberately NOT here either: any statement that verifies an instrument. Rule
-- 11 makes verification a human act — a person opens the NGX directory, reads the
-- ticker against the company, and says so. The pilot eighteen stay unverified
-- until somebody does.
--
-- A re-verification overwrites the evidence columns and writes the values it
-- replaced into audit_logs, which is append-only. The history is kept there, not
-- in a second table.

alter table public.instruments
  add column if not exists verified_by uuid references auth.users (id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists verification_self_approved boolean,
  add column if not exists verification_note text,
  add column if not exists verified_against_uri text,
  add column if not exists verified_against_document_id uuid references public.documents (id),
  add column if not exists verified_source_page integer,
  add column if not exists verified_retrieved_at timestamptz;

alter table public.instruments
  drop constraint if exists instruments_verified_uri_http,
  drop constraint if exists instruments_verified_document_page,
  drop constraint if exists instruments_verified_page_positive;

alter table public.instruments
  add constraint instruments_verified_uri_http
    check (verified_against_uri is null or verified_against_uri ~ '^https?://'),
  add constraint instruments_verified_document_page
    check (verified_against_document_id is null or verified_source_page is not null),
  add constraint instruments_verified_page_positive
    check (verified_source_page is null or verified_source_page >= 1);

-- "<= now()" is a CHECK on a moving target, so it is enforced at write time and
-- not as a constraint a restore could trip over; verify_instrument refuses it.

create or replace function public.verify_instrument(
  target_instrument uuid,
  actor_user uuid,
  p_verified_against_uri text default null,
  p_verified_against_document_id uuid default null,
  p_verified_source_page integer default null,
  p_verified_retrieved_at timestamptz default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  inst public.instruments%rowtype;
  doc_status text;
  doc_licence text;
  first_author uuid;
  self_flag boolean;
  clean_uri text := nullif(btrim(coalesce(p_verified_against_uri, '')), '');
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not verify an instrument' using errcode = '42501';
  end if;

  select * into inst from public.instruments where id = target_instrument for update;
  if inst.id is null then
    raise exception 'No such instrument: %', target_instrument using errcode = '23503';
  end if;

  if clean_uri is null and p_verified_against_document_id is null then
    raise exception 'Cite the directory page or a document the identity was checked against'
      using errcode = '23514';
  end if;
  if clean_uri is not null and clean_uri !~ '^https?://' then
    raise exception 'The directory page must be an http or https address' using errcode = '23514';
  end if;

  if p_verified_retrieved_at is null then
    raise exception 'Say when the evidence was retrieved' using errcode = '23514';
  end if;
  if p_verified_retrieved_at > now() then
    raise exception 'The evidence cannot have been retrieved in the future' using errcode = '23514';
  end if;

  if p_verified_against_document_id is not null then
    if p_verified_source_page is null or p_verified_source_page < 1 then
      raise exception 'Cite the page of the document' using errcode = '23514';
    end if;
    select review_status, licence_class into doc_status, doc_licence
      from public.documents where id = p_verified_against_document_id;
    if doc_status is null then
      raise exception 'No such document: %', p_verified_against_document_id using errcode = '23503';
    end if;
    if doc_status <> 'approved' then
      raise exception 'A verification must cite an approved document' using errcode = '23514';
    end if;
    if doc_licence = 'unverified' then
      raise exception 'A verification cannot cite a document whose licence is unverified'
        using errcode = '23514';
    end if;
  elsif p_verified_source_page is not null then
    raise exception 'A page belongs to a cited document' using errcode = '23514';
  end if;

  -- An instrument has no recorder of its own: record_company_profile creates it
  -- as a side effect, so the author is the company's first profile version.
  -- Unknown authorship counts as self-verification — if that account has been
  -- deleted the foreign key has nulled it, and reading "someone independent
  -- checked this" out of a null asserts a second pair of eyes nobody can show.
  if inst.company_id is not null then
    select changed_by into first_author
      from public.company_profile_versions
     where company_id = inst.company_id
     order by version asc limit 1;
  end if;
  self_flag := first_author is null or first_author = actor_user;

  if self_flag and public.setting_bool('review.require_two_person', false) then
    raise exception 'Someone other than the person who created this instrument must verify it'
      using errcode = '42501';
  end if;

  update public.instruments
     set verified_by = actor_user,
         verified_at = now(),
         verification_self_approved = self_flag,
         verification_note = clean_note,
         verified_against_uri = clean_uri,
         verified_against_document_id = p_verified_against_document_id,
         verified_source_page = p_verified_source_page,
         verified_retrieved_at = p_verified_retrieved_at
   where id = target_instrument;

  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    'instrument.verified',
    jsonb_build_object(
      'instrument_id', target_instrument,
      'company_id', inst.company_id,
      'self_approved', self_flag,
      'verified_against_uri', clean_uri,
      'verified_against_document_id', p_verified_against_document_id,
      'verified_source_page', p_verified_source_page,
      'verified_retrieved_at', p_verified_retrieved_at,
      'note', clean_note,
      'previous', case when inst.verified_at is null then null else jsonb_build_object(
        'verified_by', inst.verified_by,
        'verified_at', inst.verified_at,
        'self_approved', inst.verification_self_approved,
        'verified_against_uri', inst.verified_against_uri,
        'verified_against_document_id', inst.verified_against_document_id,
        'verified_source_page', inst.verified_source_page,
        'verified_retrieved_at', inst.verified_retrieved_at,
        'note', inst.verification_note
      ) end
    )
  );
end;
$$;

revoke all on function public.verify_instrument(uuid, uuid, text, uuid, integer, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.verify_instrument(uuid, uuid, text, uuid, integer, timestamptz, text)
  to service_role;
