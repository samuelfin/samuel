-- Samuel Terminal — verification follows the ticker.
--
-- Stage 3e.0 records a person's check of an instrument's identity in eight
-- verified_* columns on public.instruments, and 3e.1 makes that the gate for
-- publishing a corporate action. But what the check attests to — the NGX ticker —
-- lives in instrument_identifiers. upsert_company_profile, open to an analyst (a
-- role that may never verify anything), closes the old identifier and opens a new
-- one against the SAME instrument row on a symbol change, and nothing cleared the
-- evidence: an approved dividend kept displaying against a ticker nobody had
-- checked, under "Verified, evidence retrieved <date>: <the old directory URL>".
--
-- 1. upsert_company_profile is reproduced from 202611200003 unchanged, except
--    that, inside the symbol-change branch, it now clears the verification and
--    writes what it discarded to audit_logs (instrument.verification_cleared),
--    shaped like verify_instrument's `previous`. A person looks again (rule 11).
-- 2. corporate_action_is_published tests verified_at, the column
--    instruments_verified_needs_evidence and _flag_present actually pin, not
--    verified_retrieved_at, which those constraints permit without verified_at.
--
-- create or replace in a new migration, so it reaches a database that has already
-- run the originals.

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
      select * into discarded from public.instruments
       where id = equity_instrument and verified_at is not null
       for update;

      if discarded.id is not null then
        update public.instruments
           set verified_by = null,
               verified_at = null,
               verification_self_approved = null,
               verification_note = null,
               verified_against_uri = null,
               verified_against_document_id = null,
               verified_source_page = null,
               verified_retrieved_at = null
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
