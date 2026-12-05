-- Samuel Terminal — the verifier names the ticker.
--
-- 202612020006 recorded in verified_symbol the symbol that was live when
-- verify_instrument ran, and made the publish gate require it to still be live.
-- That proves continuity, not support: a person re-submitting the OLD directory
-- page after a rename had the NEW ticker read off the register and stamped onto
-- the old evidence, and the gate reopened.
--
-- So verified_symbol becomes what a person says they SAW on the cited page.
--   1. verify_instrument takes a required p_observed_symbol and refuses unless it
--      is not distinct from the live ngx_symbol. Null means "this identity carried
--      no ticker and the page showed none". The gate's comparison now checks a
--      person's claim against the register as it stands.
--   2. A date backstop: evidence retrieved before the live ticker's valid_from is
--      refused. LIMITS, stated plainly: valid_from is a date, so evidence retrieved
--      earlier on the day of a rename still passes, and a rename recorded days
--      after it took effect leaves a window in which pre-rename evidence is later
--      than valid_from. Neither check makes a false attestation impossible; it is
--      a named person's claim, kept in the audit log with their name on it
--      (rule 11), and the gate is the second line behind it.
--   3. THE STALE OVERLOAD. Adding a parameter does not replace a function; it
--      creates a second one, and the 7-argument verify_instrument would stay in
--      pg_proc with its service_role grant, callable and unchecked. It is dropped
--      explicitly below, after the new one exists.
--
-- Everything is in this file; earlier migrations are not edited.

create or replace function public.verify_instrument(
  target_instrument uuid,
  actor_user uuid,
  p_observed_symbol text,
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
  symbol_recorded boolean;
  self_flag boolean;
  clean_uri text := nullif(btrim(coalesce(p_verified_against_uri, '')), '');
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  live_symbol text;
  live_from date;
  clean_observed text := nullif(upper(btrim(coalesce(p_observed_symbol, ''))), '');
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

  -- "No company" is not the same fact as "author unknown", and treating it as
  -- one would record a self-verification of an identity nobody authored — and,
  -- under two-person review, make indices, bonds and FX rates unverifiable by
  -- anybody at all. Refused until that case is designed.
  if inst.company_id is null then
    raise exception 'Only a company instrument can be verified this way'
      using errcode = '23514';
  end if;

  -- An instrument has no recorder of its own: upsert_company_profile creates it
  -- as a side effect, inside `if clean_symbol is not null`. So the identity is
  -- born at whichever profile version first supplied a ticker, which need not be
  -- version 1 — a symbol is mandatory only for a listed company, and every
  -- pre-listing company gets its ticker later. The author of the identity is
  -- therefore the author of the earliest version carrying a symbol, not the
  -- author of the company.
  --
  -- Unknown authorship counts as self-verification — if that account has been
  -- deleted the foreign key has nulled it, and reading "someone independent
  -- checked this" out of a null asserts a second pair of eyes nobody can show.
  -- "No version ever carried a symbol" and "the version that carried it has no
  -- author left" are different facts, and collapsing them would read the
  -- company's author in the second case — letting a third person verify and be
  -- recorded as independent of an identity whose author nobody can name. So the
  -- row is found first, and its null author is kept as the answer.
  select exists (
    select 1 from public.company_profile_versions
     where company_id = inst.company_id and ngx_symbol is not null
  ) into symbol_recorded;

  if symbol_recorded then
    select changed_by into first_author
      from public.company_profile_versions
     where company_id = inst.company_id and ngx_symbol is not null
     order by version asc limit 1;
  else
    -- The identity has never carried a symbol: fall back to the company's author.
    select changed_by into first_author
      from public.company_profile_versions
     where company_id = inst.company_id
     order by version asc limit 1;
  end if;

  -- Anyone who has written a version carrying this symbol has had a hand in the
  -- identity, so their check is not independent. Deliberately cautious: a
  -- version records the live symbol even when the editor did not change it, so
  -- an editor who touched only the sector is counted too. Over-flagging records
  -- a doubt; under-flagging asserts an independence nobody can show.
  self_flag := first_author is null or first_author = actor_user
    or exists (
      select 1 from public.company_profile_versions
       where company_id = inst.company_id and changed_by = actor_user
         and ngx_symbol is not null
    );

  if self_flag and public.setting_bool('review.require_two_person', false) then
    raise exception 'Someone other than the person who created this instrument must verify it'
      using errcode = '42501';
  end if;

  -- The identity being attested to, read under the row lock taken above. At most
  -- one ngx_symbol is live per instrument
  -- (instrument_identifiers_current_scheme_uidx, and provider_id is null for this
  -- scheme), so the select returns at most one row.
  select ii.value, ii.valid_from into live_symbol, live_from
    from public.instrument_identifiers ii
   where ii.instrument_id = target_instrument
     and ii.scheme = 'ngx_symbol' and ii.valid_to is null;

  -- What the verifier says they read on the cited page must be the ticker this
  -- instrument carries now. A null on both sides says the identity carried no
  -- ticker and the page showed none. A person re-checking a changed ticker with
  -- the old page can only name the old ticker, and is refused here.
  if clean_observed is distinct from live_symbol then
    raise exception 'That is not the ticker this instrument carries' using errcode = '23514';
  end if;

  -- Evidence retrieved before the live ticker was opened cannot have shown it.
  -- A backstop, not a proof: valid_from is a date, so evidence retrieved earlier
  -- on the day of a rename still passes, and a rename recorded some days after it
  -- took effect leaves a window in which pre-rename evidence is later than
  -- valid_from. Midnight UTC, matching current_date on the server.
  if live_from is not null
     and p_verified_retrieved_at < (live_from::timestamp at time zone 'UTC') then
    raise exception 'The evidence predates this ticker; retrieve the directory page again'
      using errcode = '23514';
  end if;

  update public.instruments
     set verified_by = actor_user,
         verified_at = now(),
         verification_self_approved = self_flag,
         verification_note = clean_note,
         verified_against_uri = clean_uri,
         verified_against_document_id = p_verified_against_document_id,
         verified_source_page = p_verified_source_page,
         verified_retrieved_at = p_verified_retrieved_at,
         verified_symbol = clean_observed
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
      'verified_symbol', clean_observed,
      'note', clean_note,
      'previous', case when inst.verified_at is null then null else jsonb_build_object(
        'verified_by', inst.verified_by,
        'verified_at', inst.verified_at,
        'self_approved', inst.verification_self_approved,
        'verified_against_uri', inst.verified_against_uri,
        'verified_against_document_id', inst.verified_against_document_id,
        'verified_source_page', inst.verified_source_page,
        'verified_retrieved_at', inst.verified_retrieved_at,
        'verified_symbol', inst.verified_symbol,
        'note', inst.verification_note
      ) end
    )
  );
end;
$$;

revoke all on function public.verify_instrument(uuid, uuid, text, text, uuid, integer, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.verify_instrument(uuid, uuid, text, text, uuid, integer, timestamptz, text)
  to service_role;

-- The old arity, with the old grant, must not survive beside the new function.
drop function if exists public.verify_instrument(uuid, uuid, text, uuid, integer, timestamptz, text);
