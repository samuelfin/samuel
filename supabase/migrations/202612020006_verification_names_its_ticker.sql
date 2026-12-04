-- Samuel Terminal — a verification names the ticker it checked.
--
-- 202612020005 cleared an instrument's verification inside upsert_company_profile's
-- symbol-change branch. That was not enough, for two reasons the review found.
--
-- 1. Nothing tied the recorded evidence to the identifier it certified, so the
--    gate read "verified" without asking "verified against what". A verification
--    that was in flight when the ticker moved, committing afterwards, left the
--    instrument verified against the ticker that had just been closed.
-- 2. The clearing's locking read filtered on verified_at is not null. LockRows
--    sits above the filter, so a row that did not yet satisfy it was never
--    locked and an uncommitted verify_instrument was invisible to it.
--
-- So: instruments.verified_symbol records the live NGX symbol at the time of the
-- check (null meaning the identity carried none), corporate_action_is_published
-- requires it to still be the live one, and upsert_company_profile now locks the
-- instrument row unconditionally. The first two make the gate self-enforcing
-- regardless of lock ordering; the third keeps the clearing and its audit trail
-- honest and the desk accurate straight away.
--
-- What this does NOT do: stop a person re-verifying a changed ticker with the old
-- evidence. verify_instrument records whatever symbol is live when a person
-- verifies; that the new ticker was genuinely checked is still a human act
-- (rule 11), not something the database can read out of the evidence.
--
-- Everything is create or replace / add column, so it reaches a database that has
-- already run the earlier migrations, which are not edited.

alter table public.instruments
  add column if not exists verified_symbol text;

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
  symbol_recorded boolean;
  self_flag boolean;
  clean_uri text := nullif(btrim(coalesce(p_verified_against_uri, '')), '');
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  live_symbol text;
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

  -- The identity being attested to: the live NGX symbol, read under the row lock
  -- taken above. Null is meaningful: this identity carried no ticker when it was
  -- checked. At most one ngx_symbol is live per instrument
  -- (instrument_identifiers_current_scheme_uidx, and provider_id is null for
  -- this scheme), so the select returns at most one row.
  select ii.value into live_symbol
    from public.instrument_identifiers ii
   where ii.instrument_id = target_instrument
     and ii.scheme = 'ngx_symbol' and ii.valid_to is null;

  update public.instruments
     set verified_by = actor_user,
         verified_at = now(),
         verification_self_approved = self_flag,
         verification_note = clean_note,
         verified_against_uri = clean_uri,
         verified_against_document_id = p_verified_against_document_id,
         verified_source_page = p_verified_source_page,
         verified_retrieved_at = p_verified_retrieved_at,
         verified_symbol = live_symbol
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
      'verified_symbol', live_symbol,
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

revoke all on function public.verify_instrument(uuid, uuid, text, uuid, integer, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.verify_instrument(uuid, uuid, text, uuid, integer, timestamptz, text)
  to service_role;

create or replace function public.upsert_company_profile(
  actor_user uuid,
  p_name text,
  p_slug text,
  p_listing_status text,
  p_company_id uuid default null,
  p_legal_name text default null,
  p_sector_id text default null,
  p_industry text default null,
  p_description text default null,
  p_website text default null,
  p_listing_board text default null,
  p_ngx_symbol text default null,
  p_change_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  company public.companies%rowtype;
  target_company uuid;
  clean_name text := btrim(coalesce(p_name, ''));
  clean_slug text;
  clean_symbol text;
  clean_board text := nullif(btrim(coalesce(p_listing_board, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_change_reason, '')), '');
  current_symbol text;
  live_symbol text;
  equity_instrument uuid;
  discarded public.instruments%rowtype;
  next_version integer := 1;
begin
  if not exists (select 1 from public.platform_admins where user_id = actor_user)
     and not exists (
       select 1 from public.platform_staff
       where user_id = actor_user and role = 'analyst'
     ) then
    raise exception 'Actor may not edit company profiles' using errcode = '42501';
  end if;

  if clean_name = '' then
    raise exception 'A company needs a name' using errcode = '23514';
  end if;

  clean_slug := coalesce(
    public.company_slug_candidate(p_slug),
    public.company_slug_candidate(clean_name)
  );
  if clean_slug is null then
    raise exception 'That name produces no usable web address; give the address explicitly'
      using errcode = '23514';
  end if;

  -- The same padding and truncation the backfill applies, so a very long or very
  -- short name is handled here rather than reaching companies_slug_check as a
  -- bare constraint violation.
  if char_length(clean_slug) < 2 then
    clean_slug := clean_slug || '-co';
  end if;
  if char_length(clean_slug) > 120 then
    clean_slug := btrim(left(clean_slug, 120), '-');
  end if;

  -- An NGX symbol is upper case letters and digits, sometimes with a dot. The
  -- same shape instrument_identifiers enforces, checked here for a readable
  -- message.
  clean_symbol := nullif(upper(btrim(coalesce(p_ngx_symbol, ''))), '');
  if clean_symbol is not null and clean_symbol !~ '^[A-Z][A-Z0-9.]{1,14}$' then
    raise exception 'That is not a valid NGX symbol' using errcode = '23514';
  end if;

  -- A listed company must be addressable by the symbol a reader knows. One that
  -- has not listed, or no longer trades, need not be.
  if p_listing_status = 'listed' and clean_symbol is null then
    raise exception 'A listed company must have its NGX symbol recorded' using errcode = '23514';
  end if;

  if p_company_id is null then
    perform set_config('sfi.company_write', '1', true);
    insert into public.companies (
      name, legal_name, slug, sector_id, industry, description, website,
      listing_status, listing_board
    )
    values (
      clean_name, nullif(btrim(coalesce(p_legal_name, '')), ''), clean_slug, p_sector_id,
      nullif(btrim(coalesce(p_industry, '')), ''), nullif(btrim(coalesce(p_description, '')), ''),
      nullif(btrim(coalesce(p_website, '')), ''), p_listing_status, clean_board
    )
    returning id into target_company;
    perform set_config('sfi.company_write', '0', true);
  else
    select * into company from public.companies where id = p_company_id for update;
    if company.id is null then
      raise exception 'No such company: %', p_company_id using errcode = '23503';
    end if;
    if clean_reason is null then
      raise exception 'Say why the profile is changing; the change is kept as history'
        using errcode = '23514';
    end if;

    select value into current_symbol
      from public.instrument_identifiers ii
      join public.instruments i on i.id = ii.instrument_id
     where i.company_id = company.id and i.asset_class = 'equity'
       and ii.scheme = 'ngx_symbol' and ii.valid_to is null
     limit 1;

    -- Nothing to record is not an error worth a row in the history, but it is
    -- worth saying so rather than reporting a successful save.
    if clean_name = company.name
       and nullif(btrim(coalesce(p_legal_name, '')), '') is not distinct from company.legal_name
       and clean_slug = company.slug
       and p_sector_id is not distinct from company.sector_id
       and nullif(btrim(coalesce(p_industry, '')), '') is not distinct from company.industry
       and nullif(btrim(coalesce(p_description, '')), '') is not distinct from company.description
       and nullif(btrim(coalesce(p_website, '')), '') is not distinct from company.website
       and p_listing_status = company.listing_status
       and clean_board is not distinct from company.listing_board
       and clean_symbol is not distinct from current_symbol then
      raise exception 'Nothing changed' using errcode = '23514';
    end if;

    target_company := company.id;

    perform set_config('sfi.company_write', '1', true);
    update public.companies
       set name = clean_name,
           legal_name = nullif(btrim(coalesce(p_legal_name, '')), ''),
           slug = clean_slug,
           sector_id = p_sector_id,
           industry = nullif(btrim(coalesce(p_industry, '')), ''),
           description = nullif(btrim(coalesce(p_description, '')), ''),
           website = nullif(btrim(coalesce(p_website, '')), ''),
           listing_status = p_listing_status,
           listing_board = clean_board
     where id = target_company;
    perform set_config('sfi.company_write', '0', true);
  end if;

  -- The ticker lives on the equity instrument, with effective dates, so a rename
  -- closes the old symbol and opens a new one rather than overwriting it.
  if clean_symbol is not null then
    select id into equity_instrument
      from public.instruments
     where company_id = target_company and asset_class = 'equity'
     limit 1;

    if equity_instrument is null then
      insert into public.instruments (company_id, asset_class, name, currency)
      values (target_company, 'equity', clean_name, 'NGN')
      returning id into equity_instrument;
    end if;

    select value into current_symbol
      from public.instrument_identifiers
     where instrument_id = equity_instrument and scheme = 'ngx_symbol' and valid_to is null
     limit 1;

    if current_symbol is distinct from clean_symbol then
      update public.instrument_identifiers
         set valid_to = current_date
       where instrument_id = equity_instrument and scheme = 'ngx_symbol' and valid_to is null;

      insert into public.instrument_identifiers (instrument_id, scheme, value, valid_from)
      values (equity_instrument, 'ngx_symbol', clean_symbol, current_date);

      -- The verification attested to the ticker that has just been closed. Keeping
      -- it would let a role that can never verify move a verified instrument onto
      -- an identity nobody checked, and leave approved corporate actions
      -- displaying against it. The evidence is discarded here and kept in the audit
      -- log; the figures desk must verify the new ticker itself.
      --
      -- The row is locked unconditionally and verified_at tested afterwards. A
      -- locking read with a WHERE clause takes locks only on rows that pass the
      -- filter, so an in-flight verify_instrument whose update has not committed
      -- would be invisible here and could commit after this change. Locking first
      -- makes the two serialise on the row verify_instrument also locks.
      select * into discarded from public.instruments
       where id = equity_instrument
       for update;

      if discarded.verified_at is not null then
        update public.instruments
           set verified_by = null,
               verified_at = null,
               verification_self_approved = null,
               verification_note = null,
               verified_against_uri = null,
               verified_against_document_id = null,
               verified_source_page = null,
               verified_retrieved_at = null,
               verified_symbol = null
         where id = equity_instrument;

        insert into public.audit_logs (actor_user_id, action, details)
        values (
          actor_user,
          'instrument.verification_cleared',
          jsonb_build_object(
            'instrument_id', equity_instrument,
            'company_id', target_company,
            'old_symbol', current_symbol,
            'new_symbol', clean_symbol,
            'discarded', jsonb_build_object(
              'verified_by', discarded.verified_by,
              'verified_at', discarded.verified_at,
              'self_approved', discarded.verification_self_approved,
              'verified_against_uri', discarded.verified_against_uri,
              'verified_against_document_id', discarded.verified_against_document_id,
              'verified_source_page', discarded.verified_source_page,
              'verified_retrieved_at', discarded.verified_retrieved_at,
              'verified_symbol', discarded.verified_symbol,
              'note', discarded.verification_note
            )
          )
        );
      end if;
    end if;
  end if;

  -- The symbol as it actually stands once the maintenance above has run, not the
  -- argument that was passed. Omitting p_ngx_symbol leaves an existing symbol in
  -- place, so recording the argument would write null into a version whose
  -- company still carries that symbol, and the history would contradict the
  -- register it is supposed to explain.
  select ii.value into live_symbol
    from public.instrument_identifiers ii
    join public.instruments i on i.id = ii.instrument_id
   where i.company_id = target_company and i.asset_class = 'equity'
     and ii.scheme = 'ngx_symbol' and ii.valid_to is null
   limit 1;

  select coalesce(max(version), 0) + 1 into next_version
    from public.company_profile_versions where company_id = target_company;

  insert into public.company_profile_versions (
    company_id, version, name, legal_name, slug, sector_id, industry, description,
    website, listing_status, listing_board, ngx_symbol, change_reason, changed_by
  )
  select target_company, next_version, c.name, c.legal_name, c.slug, c.sector_id, c.industry,
         c.description, c.website, c.listing_status, c.listing_board, live_symbol,
         clean_reason, actor_user
    from public.companies c where c.id = target_company;

  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    case when p_company_id is null then 'company.created' else 'company.profile_changed' end,
    jsonb_build_object(
      'company_id', target_company,
      'version', next_version,
      'slug', clean_slug,
      'ngx_symbol', live_symbol,
      'listing_status', p_listing_status,
      'reason', clean_reason
    )
  );

  return target_company;
end;
$$;

-- The grants are unchanged by create or replace; restated so this file stands on
-- its own against the original's.
revoke all on function public.upsert_company_profile(uuid, text, text, text, uuid, text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.upsert_company_profile(uuid, text, text, text, uuid, text, text, text, text, text, text, text, text)
  to service_role;

create or replace function public.corporate_action_is_published(target uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.corporate_actions a
      join public.instruments i on i.id = a.instrument_id
      join public.companies c on c.id = i.company_id
     where a.id = target
       and a.review_status in ('approved', 'withdrawn')
       -- Approved says a reader may reach the symbol. Verified says a person
       -- checked it against the exchange. A dividend needs both. verified_at is
       -- the column the instruments_verified_* constraints pin.
       and i.review_status = 'approved'
       and i.verified_at is not null
       and c.review_status = 'approved'
       -- The verification names the ticker it checked, and that ticker must still
       -- be the live one. IS NOT DISTINCT FROM so "no ticker then, no ticker now"
       -- matches while a first ticker added to a verified instrument does not.
       -- Single-valued: instrument_identifiers_current_scheme_uidx allows one live
       -- ngx_symbol per instrument. This makes the gate self-enforcing: a
       -- verification that commits after a symbol change carries the old symbol
       -- and fails here whatever order the two transactions ran in.
       and i.verified_symbol is not distinct from (
             select ii.value
               from public.instrument_identifiers ii
              where ii.instrument_id = i.id
                and ii.scheme = 'ngx_symbol'
                and ii.valid_to is null
           )
       -- Every source in the published chain, not only the head: a later version
       -- cites an older one's document for fields that did not move. A pending or
       -- rejected version was never published, so its source is not asked about.
       and not exists (
         select 1
           from public.corporate_actions v
          where v.root_action_id = a.root_action_id
            and v.review_status in ('approved', 'superseded', 'withdrawn')
            and not public.is_displayable_source(v.source_record_id)
       )
  );
$$;

revoke all on function public.corporate_action_is_published(uuid) from public, anon;
grant execute on function public.corporate_action_is_published(uuid) to authenticated, service_role;
