-- Samuel Terminal — the register of dividends and corporate actions.
--
-- A cash dividend, a bonus or rights issue, a split or a consolidation is a claim
-- about what a shareholder is owed or holds, and a reader acts on it with money.
-- So a row here is not a note about a notice: it is a cited, reviewed, versioned
-- claim, and this migration makes the database hold that, not a convention.
--
-- What this migration is, and is not
-- ----------------------------------
-- It is the table, its constraints, who may read it, (3e.2) the one function that
-- records a pending row, and (3e.3) the version chain, its declared-diff check,
-- review and withdrawal. The reader projection is 3e.4. Writes go through
-- record_corporate_action, review_corporate_action and withdraw_corporate_action,
-- called by the privileged role; the CHECKs stay as the backstop.
--
-- Why one table, and why the shape is enforced
-- --------------------------------------------
-- The five action types share a citation, a version chain and a review, and
-- differ in what they carry: a dividend carries a kind, a period and money; the
-- four share-count actions carry a ratio and no money. Each difference is a CHECK,
-- because a split carrying a dividend per share is not a typo a reader can spot.
--
-- A ratio is two integers, never a string: "1 new for every 4 held" is rendered
-- from them and never parsed back out of text.
--
-- Dates keep the precision they were given. A notice that says "March 2026" is
-- not "1 March 2026", and no date is ever computed from another: SFI does not
-- derive an ex-date, because Nigerian notices variously say qualification date,
-- closure of register and ex-date, and mapping between them is not a decision
-- this repository gets to make. A missing date is NULL and reads "Pending
-- verification" (binding rule 3).
--
-- The period uses the vocabulary financial_statements already has. Two
-- vocabularies for one concept is how a later reconciliation against the filing's
-- dividend per share silently fails to match a period.
--
-- Who may read one, and why the gate sits here
-- --------------------------------------------
-- Three questions are asked on every read, not when the row was written:
--
--   * Is the action itself published? approved, or withdrawn — a withdrawal stays
--     visible with its reason, because nothing is deleted in place (rule 6).
--   * Has anyone checked the identity it is keyed on? review_company approves an
--     instrument along with its company, with no evidence, and is entitled to; so
--     "approved" says a reader may reach the symbol and nothing about whether the
--     ticker was ever checked against the exchange. A dividend keyed on an
--     unchecked ticker is a published claim about possibly the wrong company, so
--     the instrument must also carry verification evidence (stage 3e.0). The gate
--     lives here and not on the instrument, so approving a company never fails.
--   * Does every source under it still permit display? A reader sees a figure only
--     while the licence behind it holds today (binding rule 8, as in
--     202611260005). The question is asked of every published version in the
--     chain, not only the newest: a later version cites an older version's
--     document for the fields that did not move, so one lapsed licence anywhere in
--     the chain hides the whole action rather than displaying fields whose
--     evidence a reader may no longer see.
--
-- The predicate was written for chains before they existed so that no later stage
-- has to remember to widen it; section 5 is where they begin.
--
-- What a version declares, and what it need not (3e.3)
-- ----------------------------------------------------
-- A version after the first names, in changed_fields, the columns whose value
-- differs from the version it supersedes, and a trigger computes the real
-- difference and refuses when the two disagree in either direction. The columns
-- compared are every column of the table except the list in
-- corporate_action_undeclarable_columns(), so a column added later is compared by
-- default rather than slipping past the check. Each is compared on its own with
-- IS DISTINCT FROM, never as text: 1.50 and 1.5 are one amount, and a null is a
-- value, not a missing key.
--
-- Provenance is on that excluded list as a recorded decision: document_id,
-- source_page, announcement_id and source_record_id are neither declarable nor
-- compared. A correction normally cites the NEW notice, so counting the citation as
-- a change would make every genuine correction fail. In exchange, record_
-- corporate_action validates a new version's source exactly as it validates a
-- first version's: an approved document with a page and a licence that is not
-- unverified, or a published announcement. A date's _on and _precision are
-- separate columns, and changing either means declaring that column by name.
--
-- Known limits, accepted and not enforced
-- ---------------------------------------
-- The privileged role can still drive a legal transition, pending -> approved, by a
-- direct UPDATE, bypassing review_corporate_action. A trigger cannot tell its
-- callers apart. What the row guard does still hold for such an update: the
-- review_self_approved it writes must be true (rule 9), and a self-approval is
-- refused while two-person review is on. What it cannot give is the audit row, and
-- the predecessor stays approved, so the chain ends the transaction with two
-- approved heads; the deferred check at the end of section 7 refuses that at
-- commit, which is a backstop for a mistake and not a defence against the role.
-- Separately, a session that sets session_replication_role to replica switches off
-- every trigger on this table, constraint triggers included. Both are trust in the
-- service role. Phase 5's entitlements layer is where they are revisited. Nothing
-- is built around either here.
--
-- A third limit, recorded here because it is not visible from the code: the five
-- FOR UPDATE locks in this file (the review target and the predecessor in review,
-- the supersede target in record, the withdrawal target, and the diff trigger's
-- read of the superseded row) are correct but unproven. Removing any one of them
-- fails no test, because the test harness is PGlite with a single connection and
-- true concurrency is not expressible in it. They are reasoned, not covered. Any
-- edit to them deserves more care than a green suite implies.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table if not exists public.corporate_actions (
  id uuid primary key default gen_random_uuid(),

  -- Identity and type. The company is reached through the instrument; a second
  -- company column would be a second answer to one question.
  instrument_id uuid not null references public.instruments (id) on delete restrict,
  action_type text not null check (
    action_type in ('cash_dividend', 'bonus_issue', 'rights_issue', 'share_split', 'share_consolidation')
  ),
  dividend_kind text check (dividend_kind is null or dividend_kind in ('interim', 'final', 'special')),
  -- The financial period the action relates to, in the vocabulary
  -- financial_statements uses.
  period_type text check (period_type is null or period_type in ('FY', 'H1', 'Q1', 'Q2', 'Q3', 'Q4', '9M')),
  period_end date,

  -- Money: a cash dividend, and the subscription price of a rights issue.
  currency char(3) check (currency is null or currency ~ '^[A-Z]{3}$'),
  gross_per_share numeric check (gross_per_share is null or gross_per_share > 0),
  -- A fraction: 0.1000 is 10 per cent.
  wht_rate numeric(5, 4) check (wht_rate is null or (wht_rate >= 0 and wht_rate <= 1)),
  -- Only where the notice states a net figure. Otherwise the reader surface shows
  -- a derived net, labelled derived (binding rule 4); the arithmetic is not stored.
  net_per_share_reported numeric check (net_per_share_reported is null or net_per_share_reported > 0),
  subscription_price numeric check (subscription_price is null or subscription_price > 0),

  -- Ratio: bonus, rights, split, consolidation.
  ratio_new integer check (ratio_new is null or ratio_new > 0),
  ratio_per_existing integer check (ratio_per_existing is null or ratio_per_existing > 0),

  -- Seven dates, each with the precision the notice gave it.
  declared_on date,
  declared_precision text check (declared_precision is null or declared_precision in ('day', 'month', 'year')),
  qualification_on date,
  qualification_precision text check (
    qualification_precision is null or qualification_precision in ('day', 'month', 'year')
  ),
  closure_on date,
  closure_precision text check (closure_precision is null or closure_precision in ('day', 'month', 'year')),
  agm_on date,
  agm_precision text check (agm_precision is null or agm_precision in ('day', 'month', 'year')),
  payment_on date,
  payment_precision text check (payment_precision is null or payment_precision in ('day', 'month', 'year')),
  rights_open_on date,
  rights_open_precision text check (
    rights_open_precision is null or rights_open_precision in ('day', 'month', 'year')
  ),
  rights_close_on date,
  rights_close_precision text check (
    rights_close_precision is null or rights_close_precision in ('day', 'month', 'year')
  ),

  -- Provenance. The source record is derived from the cited document by the
  -- recording function (3e.2) and never accepted from a caller, so an action
  -- cannot cite one document and carry another's licence and retrieval time.
  document_id uuid references public.documents (id) on delete restrict,
  source_page integer check (source_page is null or source_page > 0),
  announcement_id uuid references public.announcements (id) on delete restrict,
  source_record_id uuid not null references public.source_records (id),

  -- The version chain. Corrections are new versions, never edits (rule 6).
  -- root_action_id is the first version's id, stored rather than walked, so a
  -- grouped view is one indexed query; a first version carries its own id.
  version integer not null default 1 check (version >= 1),
  supersedes_id uuid references public.corporate_actions (id) on delete restrict,
  root_action_id uuid not null references public.corporate_actions (id) on delete restrict,
  correction_reason text check (
    correction_reason is null
    or (char_length(btrim(correction_reason)) between 2 and 500 and correction_reason !~ '[[:cntrl:]]')
  ),
  changed_fields text[],
  note text check (
    note is null or (char_length(btrim(note)) between 2 and 500 and note !~ '[[:cntrl:]]')
  ),

  -- Review. The date a person approved it is the date it was verified; there is
  -- no second column for it.
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn')),
  review_reason text,
  recorded_by uuid references auth.users (id) on delete set null,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_self_approved boolean not null default false,
  withdrawn_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawal_reason text check (
    withdrawal_reason is null
    or (char_length(btrim(withdrawal_reason)) between 2 and 500 and withdrawal_reason !~ '[[:cntrl:]]')
  ),
  created_at timestamptz not null default now(),

  unique (root_action_id, version),

  -- A dividend has a kind; nothing else does.
  constraint corporate_actions_kind_check check (
    (action_type = 'cash_dividend') = (dividend_kind is not null)
  ),
  -- A dividend is lined up against a filing's dividend per share by its period, so
  -- it needs one. A split or consolidation relates to no period.
  constraint corporate_actions_period_check check (
    (action_type = 'cash_dividend' and period_type is not null and period_end is not null)
    or (action_type in ('share_split', 'share_consolidation') and period_type is null and period_end is null)
    or action_type in ('bonus_issue', 'rights_issue')
  ),
  constraint corporate_actions_period_pair_check check ((period_type is null) = (period_end is null)),
  -- The four share-count actions carry a ratio as two integers; a dividend none.
  constraint corporate_actions_ratio_check check (
    case when action_type = 'cash_dividend'
      then ratio_new is null and ratio_per_existing is null
      else ratio_new is not null and ratio_per_existing is not null
    end
  ),
  -- Dividend money belongs to a dividend; the subscription price to a rights issue.
  constraint corporate_actions_dividend_money_check check (
    action_type = 'cash_dividend'
    or (gross_per_share is null and wht_rate is null and net_per_share_reported is null)
  ),
  constraint corporate_actions_subscription_check check (
    subscription_price is null or action_type = 'rights_issue'
  ),
  -- An amount with no currency is not an amount.
  constraint corporate_actions_amount_currency_check check (
    (gross_per_share is null and net_per_share_reported is null and subscription_price is null)
    or currency is not null
  ),
  -- Each date has a precision exactly when it has a date.
  constraint corporate_actions_declared_pair_check check ((declared_on is null) = (declared_precision is null)),
  constraint corporate_actions_qualification_pair_check check (
    (qualification_on is null) = (qualification_precision is null)
  ),
  constraint corporate_actions_closure_pair_check check ((closure_on is null) = (closure_precision is null)),
  constraint corporate_actions_agm_pair_check check ((agm_on is null) = (agm_precision is null)),
  constraint corporate_actions_payment_pair_check check ((payment_on is null) = (payment_precision is null)),
  constraint corporate_actions_rights_open_pair_check check (
    (rights_open_on is null) = (rights_open_precision is null)
  ),
  constraint corporate_actions_rights_close_pair_check check (
    (rights_close_on is null) = (rights_close_precision is null)
  ),
  -- A reader is shown this; it needs a source they can follow, to a page.
  constraint corporate_actions_source_check check (document_id is not null or announcement_id is not null),
  constraint corporate_actions_page_check check (document_id is null or source_page is not null)
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists corporate_actions_instrument_idx
  on public.corporate_actions (instrument_id, period_end desc);

create index if not exists corporate_actions_chain_idx
  on public.corporate_actions (root_action_id, version);

-- The desk queue: what is waiting for a person.
create index if not exists corporate_actions_pending_idx
  on public.corporate_actions (created_at) where review_status = 'pending';

-- ---------------------------------------------------------------------------
-- 3. Who may read one
-- ---------------------------------------------------------------------------

alter table public.corporate_actions enable row level security;

revoke all on public.corporate_actions from anon, authenticated;
grant select on public.corporate_actions to authenticated;
grant all on public.corporate_actions to service_role;

-- A security definer function, as statement_is_published is: the lookups run with
-- no policy consulted, so a predicate that reads this table from its own policy
-- cannot recurse (42P17), and it returns exactly what the policy returns, so
-- calling it discloses nothing a SELECT would not.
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
       -- checked it against the exchange. A dividend needs both.
       and i.review_status = 'approved'
       and i.verified_retrieved_at is not null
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

-- The figures desk sees the queue it has to work through; everyone else sees only
-- what is published.
drop policy if exists "Readers see published corporate actions" on public.corporate_actions;
create policy "Readers see published corporate actions" on public.corporate_actions
for select to authenticated using (
  public.is_platform_admin()
  or public.has_staff_role(array['financial_analyst'])
  or public.corporate_action_is_published(id)
);

-- ---------------------------------------------------------------------------
-- 4. Recording an action
-- ---------------------------------------------------------------------------
--
-- A recorded action is a pending row and nothing else (binding rule 11): this
-- function never approves; review_corporate_action does, for a person. What it does own is the
-- provenance, which it derives rather than trusts:
--
--   * The cited document must be approved and must not carry an unverified
--     licence, and a cited announcement must be published: the tests
--     guard_company_succession_sources applies, for the same reason. This is the
--     only place they can be asked, because a row's source cannot be re-validated
--     when it is read.
--   * source_record_id is taken from the cited document's own earliest
--     source_records row, never from an argument, so an action cannot cite one
--     document and carry another's licence and retrieval time. An announcement
--     with no document cited beside it supplies its own source record. A source
--     with no provenance record at all is refused.
--   * root_action_id is the new row's own id for a first version, and the root of
--     the chain it corrects for a later one, whose version number is the next one
--     in that chain. A rejected version keeps its number, so a correction recorded
--     after a rejection is version 3, not a second version 2. What a later version
--     must declare, and what it may not change, is the trigger's to say (section 6);
--     this function only finds the version being corrected and locks it by its
--     primary key, so a withdrawal or a second correction cannot interleave.
--
-- p_dates is one object keyed by date name, each value
--   { "on": "2025-04-15", "precision": "day" | "month" | "year" }
-- and an absent key is an unknown date. A malformed entry, or a name the table
-- has no column for, is refused: a date silently dropped is a fact the register
-- loses. The announcements table's lifecycle column is "status", which is what
-- this function reads.
create or replace function public.record_corporate_action(
  actor_user uuid,
  p_instrument_id uuid,
  p_action_type text,
  p_dividend_kind text,
  p_period_type text,
  p_period_end date,
  p_currency char(3),
  p_gross_per_share numeric,
  p_wht_rate numeric,
  p_net_per_share_reported numeric,
  p_subscription_price numeric,
  p_ratio_new integer,
  p_ratio_per_existing integer,
  p_dates jsonb,
  p_document_id uuid,
  p_source_page integer,
  p_announcement_id uuid,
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
  new_action uuid := gen_random_uuid();
  instrument_company uuid;
  doc_status text;
  doc_licence text;
  ann_status text;
  ann_source uuid;
  source_record uuid;
  date_names constant text[] := array[
    'declared', 'qualification', 'closure', 'agm', 'payment', 'rights_open', 'rights_close'
  ];
  date_name text;
  entry jsonb;
  on_text text;
  precision_text text;
  parsed date[] := array[null, null, null, null, null, null, null]::date[];
  precisions text[] := array[null, null, null, null, null, null, null]::text[];
  i integer;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  clean_reason text := nullif(btrim(coalesce(p_correction_reason, '')), '');
  corrected public.corporate_actions%rowtype;
  chain_root uuid := new_action;
  chain_version integer := 1;
  violated text;
  waiting record;
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not enter financial figures' using errcode = '42501';
  end if;

  if p_supersedes_id is not null then
    -- By primary key, then the column is read: a filter on the status would lock
    -- only a row that currently matches, and a row that does not match yet is
    -- neither seen nor blocked. Whether it is approved is the trigger's to test.
    select * into corrected from public.corporate_actions where id = p_supersedes_id for update;
    if corrected.id is null then
      raise exception 'No such corporate action to correct: %', p_supersedes_id using errcode = '23503';
    end if;
    chain_root := corrected.root_action_id;
    select max(version) + 1 into chain_version
      from public.corporate_actions where root_action_id = chain_root;
  end if;

  select company_id into instrument_company from public.instruments where id = p_instrument_id;
  if not found then
    raise exception 'No such instrument: %', p_instrument_id using errcode = '23503';
  end if;

  -- The shape of the row, said in a sentence. The table's CHECKs say the same
  -- things as constraint names and remain as the backstop.
  if p_action_type is null or p_action_type not in (
    'cash_dividend', 'bonus_issue', 'rights_issue', 'share_split', 'share_consolidation'
  ) then
    raise exception 'Unknown action type: %', coalesce(p_action_type, 'null') using errcode = '23514';
  end if;
  if p_action_type = 'cash_dividend' then
    if p_dividend_kind is null then
      raise exception 'A cash dividend needs a dividend kind (interim, final or special)' using errcode = '23514';
    end if;
    if p_dividend_kind not in ('interim', 'final', 'special') then
      raise exception 'The dividend kind must be interim, final or special' using errcode = '23514';
    end if;
    if p_period_type is null and p_period_end is null then
      raise exception 'A cash dividend needs the period it relates to'
        using errcode = '23514';
    end if;
    if p_ratio_new is not null or p_ratio_per_existing is not null then
      raise exception 'A cash dividend carries no ratio' using errcode = '23514';
    end if;
  else
    if p_dividend_kind is not null then
      raise exception 'Only a cash dividend has a dividend kind' using errcode = '23514';
    end if;
    if p_ratio_new is null or p_ratio_per_existing is null then
      raise exception 'A % needs both ratio numbers', replace(p_action_type, '_', ' ') using errcode = '23514';
    end if;
    if p_gross_per_share is not null or p_wht_rate is not null or p_net_per_share_reported is not null then
      raise exception 'A % carries no dividend money', replace(p_action_type, '_', ' ') using errcode = '23514';
    end if;
    if p_action_type in ('share_split', 'share_consolidation') and (p_period_type is not null or p_period_end is not null) then
      raise exception 'A % does not relate to a period', replace(p_action_type, '_', ' ') using errcode = '23514';
    end if;
  end if;
  if (p_period_type is null) <> (p_period_end is null) then
    raise exception 'A period needs both its type and its end date' using errcode = '23514';
  end if;
  if p_period_type is not null and p_period_type not in ('FY', 'H1', 'Q1', 'Q2', 'Q3', 'Q4', '9M') then
    raise exception 'The period type must be one of FY, H1, Q1, Q2, Q3, Q4 or 9M' using errcode = '23514';
  end if;
  if p_ratio_new <= 0 or p_ratio_per_existing <= 0 then
    raise exception 'Ratio numbers must be positive whole numbers' using errcode = '23514';
  end if;
  if p_subscription_price is not null and p_action_type <> 'rights_issue' then
    raise exception 'A subscription price belongs to a rights issue only' using errcode = '23514';
  end if;
  if p_gross_per_share <= 0 or p_net_per_share_reported <= 0 or p_subscription_price <= 0 then
    raise exception 'Amounts per share must be greater than zero' using errcode = '23514';
  end if;
  if p_wht_rate < 0 or p_wht_rate > 1 then
    raise exception 'The withholding tax rate is a fraction between 0 and 1' using errcode = '23514';
  end if;
  if p_currency is null
     and (p_gross_per_share is not null or p_net_per_share_reported is not null or p_subscription_price is not null) then
    raise exception 'An amount needs a currency' using errcode = '23514';
  end if;
  if p_currency is not null and p_currency !~ '^[A-Z]{3}$' then
    raise exception 'The currency must be a three-letter code in capitals' using errcode = '23514';
  end if;
  if clean_note is not null
     and (char_length(clean_note) < 2 or char_length(clean_note) > 500 or clean_note ~ '[[:cntrl:]]') then
    raise exception 'The note must be 2 to 500 characters with no control characters' using errcode = '23514';
  end if;

  if p_document_id is null and p_announcement_id is null then
    raise exception 'A corporate action must cite a document or an announcement' using errcode = '23514';
  end if;

  if p_document_id is not null and (p_source_page is null or p_source_page < 1) then
    raise exception 'Cite the page number (1 or more) of the document the action appears on'
      using errcode = '23514';
  end if;

  if p_document_id is not null then
    select review_status, licence_class into doc_status, doc_licence
      from public.documents where id = p_document_id;
    if doc_status is null then
      raise exception 'No such document: %', p_document_id using errcode = '23503';
    end if;
    if doc_status <> 'approved' then
      raise exception 'A corporate action must cite an approved document' using errcode = '23514';
    end if;
    if doc_licence = 'unverified' then
      raise exception 'A corporate action cannot cite a document whose licence is unverified'
        using errcode = '23514';
    end if;

    select id into source_record
      from public.source_records
     where document_id = p_document_id
     order by retrieved_at, id
     limit 1;
    if source_record is null then
      raise exception 'That document has no provenance record; it cannot support a corporate action'
        using errcode = '23503';
    end if;
  end if;

  if p_announcement_id is not null then
    select status, source_record_id into ann_status, ann_source
      from public.announcements where id = p_announcement_id;
    if ann_status is null then
      raise exception 'No such announcement: %', p_announcement_id using errcode = '23503';
    end if;
    if ann_status <> 'published' then
      raise exception 'A corporate action must cite a published announcement' using errcode = '23514';
    end if;
    -- With no document beside it, the announcement is the citation and brings its own source.
    if source_record is null then
      source_record := ann_source;
    end if;
  end if;

  if p_dates is not null then
    if jsonb_typeof(p_dates) <> 'object' then
      raise exception 'p_dates must be an object keyed by date name' using errcode = '23514';
    end if;
    for date_name in select k from jsonb_object_keys(p_dates) k loop
      if not (date_name = any (date_names)) then
        raise exception 'Unknown date name: %', date_name using errcode = '23514';
      end if;
    end loop;
    for i in 1 .. array_length(date_names, 1) loop
      entry := p_dates -> date_names[i];
      continue when entry is null;
      if jsonb_typeof(entry) <> 'object' then
        raise exception 'The % date must be an object with "on" and "precision"', date_names[i]
          using errcode = '23514';
      end if;
      on_text := entry ->> 'on';
      precision_text := entry ->> 'precision';
      if precision_text is null or precision_text not in ('day', 'month', 'year') then
        raise exception 'The % date needs a precision of day, month or year', date_names[i]
          using errcode = '23514';
      end if;
      if on_text is null or on_text !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'The % date "%" is not a date in YYYY-MM-DD form', date_names[i], coalesce(on_text, 'null')
          using errcode = '23514';
      end if;
      begin
        parsed[i] := on_text::date;
      exception when datetime_field_overflow or invalid_datetime_format then
        raise exception 'The % date "%" is not a date in YYYY-MM-DD form', date_names[i], on_text
          using errcode = '23514';
      end;
      precisions[i] := precision_text;
    end loop;
  end if;

  begin
  insert into public.corporate_actions (
    id, root_action_id, version, supersedes_id, changed_fields, correction_reason,
    instrument_id, action_type, dividend_kind,
    period_type, period_end, currency, gross_per_share, wht_rate,
    net_per_share_reported, subscription_price, ratio_new, ratio_per_existing,
    declared_on, declared_precision, qualification_on, qualification_precision,
    closure_on, closure_precision, agm_on, agm_precision,
    payment_on, payment_precision, rights_open_on, rights_open_precision,
    rights_close_on, rights_close_precision,
    document_id, source_page, announcement_id, source_record_id,
    note, review_status, recorded_by
  )
  values (
    new_action, chain_root, chain_version, p_supersedes_id, p_changed_fields, clean_reason,
    p_instrument_id, p_action_type, p_dividend_kind,
    p_period_type, p_period_end, p_currency, p_gross_per_share, p_wht_rate,
    p_net_per_share_reported, p_subscription_price, p_ratio_new, p_ratio_per_existing,
    parsed[1], precisions[1], parsed[2], precisions[2],
    parsed[3], precisions[3], parsed[4], precisions[4],
    parsed[5], precisions[5], parsed[6], precisions[6],
    parsed[7], precisions[7],
    p_document_id, p_source_page, p_announcement_id, source_record,
    clean_note, 'pending', actor_user
  );
  exception when unique_violation then
    get stacked diagnostics violated = constraint_name;
    if violated <> 'corporate_actions_one_live_successor' then
      raise;
    end if;
    select id, version, review_status into waiting
      from public.corporate_actions
     where supersedes_id = p_supersedes_id and review_status <> 'rejected';
    raise exception 'Version % of this action (%) already corrects that version and is %; review or reject it before recording another',
      waiting.version, waiting.id, waiting.review_status using errcode = '23505';
  end;

  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    case when p_supersedes_id is null then 'corporate_action.recorded' else 'corporate_action.revised' end,
    jsonb_build_object(
      'corporate_action_id', new_action,
      'root_action_id', chain_root,
      'instrument_id', p_instrument_id,
      'company_id', instrument_company,
      'action_type', p_action_type,
      'period_type', p_period_type,
      'period_end', p_period_end,
      'document_id', p_document_id,
      'announcement_id', p_announcement_id,
      'source_record_id', source_record,
      'version', chain_version,
      'supersedes_id', p_supersedes_id,
      'changed_fields', to_jsonb(p_changed_fields),
      'correction_reason', clean_reason
    )
  );

  return new_action;
end;
$$;

revoke all on function public.record_corporate_action(
  uuid, uuid, text, text, text, date, char, numeric, numeric, numeric, numeric, integer, integer,
  jsonb, uuid, integer, uuid, text, uuid, text[], text
) from public, anon, authenticated;
grant execute on function public.record_corporate_action(
  uuid, uuid, text, text, text, date, char, numeric, numeric, numeric, numeric, integer, integer,
  jsonb, uuid, integer, uuid, text, uuid, text[], text
) to service_role;

-- ---------------------------------------------------------------------------
-- 5. One live successor per version
-- ---------------------------------------------------------------------------
--
-- Without this, two pending corrections of version 1 could both be approved and
-- the chain would fork: the per-field provenance walk (design 6.3) would then have
-- two heads and no way to choose. A rejected correction never became a successor,
-- so a new one may follow it.

create unique index if not exists corporate_actions_one_live_successor
  on public.corporate_actions (supersedes_id)
  where supersedes_id is not null and review_status <> 'rejected';

-- ---------------------------------------------------------------------------
-- 6. What a version may say about itself
-- ---------------------------------------------------------------------------

-- The columns a version can neither declare nor be compared on, named once. See the
-- header for why provenance is among them. Everything else on the table is compared.
create or replace function public.corporate_action_undeclarable_columns()
returns text[]
language sql
immutable
set search_path = pg_catalog
as $$
  select array[
    'id', 'root_action_id', 'version', 'supersedes_id', 'changed_fields', 'correction_reason',
    'review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved',
    'recorded_by', 'created_at',
    'withdrawn_by', 'withdrawn_at', 'withdrawal_reason',
    'document_id', 'source_page', 'announcement_id', 'source_record_id'
  ]::text[];
$$;

-- Every column of the table not on that list: the names a version may declare, and
-- the columns the trigger compares.
create or replace function public.corporate_action_declarable_columns()
returns text[]
language sql
stable
set search_path = pg_catalog, public
as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}'::text[])
    from pg_attribute a
   where a.attrelid = 'public.corporate_actions'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and a.attname::text <> all (public.corporate_action_undeclarable_columns());
$$;

-- No row is born approved, withdrawn or reviewed, whoever inserts it (binding rule
-- 11). authenticated cannot insert at all, by privilege; this is what stops the
-- privileged role writing an approved row directly.
create or replace function public.guard_corporate_action_born_pending()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.review_status <> 'pending'
     or new.review_reason is not null
     or new.reviewed_by is not null
     or new.reviewed_at is not null
     or new.review_self_approved
     or new.withdrawn_by is not null
     or new.withdrawn_at is not null
     or new.withdrawal_reason is not null then
    raise exception 'A corporate action is recorded pending; no row is born approved, rejected or withdrawn. Approval is a person''s act, made through review_corporate_action'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- The version chain and the declared diff.
create or replace function public.guard_corporate_action_diff()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  previous public.corporate_actions%rowtype;
  declarable text[] := public.corporate_action_declarable_columns();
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
      raise exception 'A first version has no changed fields; it is the original reading of its source'
        using errcode = '23514';
    end if;
    if new.correction_reason is not null then
      raise exception 'A first version has no correction reason; it corrects nothing'
        using errcode = '23514';
    end if;
    if new.version <> 1 or new.root_action_id <> new.id then
      raise exception 'A first version is version 1 and the root of its own chain' using errcode = '23514';
    end if;
    return new;
  end if;

  -- Locked by primary key, so a withdrawal cannot slip between this check and the insert.
  select * into previous from public.corporate_actions where id = new.supersedes_id for update;
  if previous.id is null then
    raise exception 'No such corporate action to correct: %', new.supersedes_id using errcode = '23503';
  end if;
  if previous.review_status <> 'approved' then
    raise exception 'A correction must supersede an approved version; version % of this action is %',
      previous.version, previous.review_status using errcode = '23514';
  end if;
  if new.root_action_id <> previous.root_action_id then
    raise exception 'A correction carries the root of the version it corrects' using errcode = '23514';
  end if;
  select max(version) + 1 into expected_version
    from public.corporate_actions where root_action_id = previous.root_action_id;
  if new.version <> expected_version then
    raise exception 'Versions are numbered consecutively within a chain; this one must be version %', expected_version
      using errcode = '23514';
  end if;

  -- Five columns are the same event. A different instrument, type, kind or period
  -- is recorded as a new action, not declared into an existing chain, because a
  -- declared change is still a change.
  if new.instrument_id is distinct from previous.instrument_id then moved := moved || 'instrument_id'::text; end if;
  if new.action_type is distinct from previous.action_type then moved := moved || 'action_type'::text; end if;
  if new.dividend_kind is distinct from previous.dividend_kind then moved := moved || 'dividend_kind'::text; end if;
  if new.period_type is distinct from previous.period_type then moved := moved || 'period_type'::text; end if;
  if new.period_end is distinct from previous.period_end then moved := moved || 'period_end'::text; end if;
  if cardinality(moved) > 0 then
    raise exception 'A new version must describe the same instrument, action type, dividend kind and period as the one it replaces; % cannot change. A different event is recorded as a new action, not declared into an existing chain',
      array_to_string(moved, ', ') using errcode = '23514';
  end if;

  if nullif(btrim(coalesce(new.correction_reason, '')), '') is null then
    raise exception 'Say why this version changes; the correction reason is published with it'
      using errcode = '23514';
  end if;
  if new.changed_fields is null or cardinality(new.changed_fields) = 0 then
    raise exception 'A new version declares which fields it changes; changed_fields cannot be empty'
      using errcode = '23514';
  end if;

  select array_agg(f order by f) into repeated
    from (select f from unnest(new.changed_fields) f group by f having count(*) > 1) d;
  if repeated is not null then
    raise exception 'changed_fields names % more than once; name each changed field once', array_to_string(repeated, ', ')
      using errcode = '23514';
  end if;

  select array_agg(distinct coalesce(f, '(empty)') order by coalesce(f, '(empty)')) into unknown
    from unnest(new.changed_fields) f
   where f is null or f <> all (declarable);
  if unknown is not null then
    raise exception 'Not a field a version can declare: %', array_to_string(unknown, ', ')
      using errcode = '23514';
  end if;

  -- Column by column, each value against its own. jsonb here is only the carrier
  -- that lets one loop reach every column by name; what is compared is the typed
  -- value, so 1.50 and 1.5 are equal and a null is a value like any other.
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
    raise exception 'This version changes % but does not declare it; every changed field is named in changed_fields',
      array_to_string(undeclared, ', ') using errcode = '23514';
  end if;
  if cardinality(unchanged) > 0 then
    raise exception 'This version declares % as changed, but its value is the same as in the version it corrects',
      array_to_string(unchanged, ', ') using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. What may move on a row, and when
-- ---------------------------------------------------------------------------
--
-- A guard written for this table and not a widening of guard_versioned_row, which
-- three 3c tables depend on and none of which has a withdrawal.
--
--   pending   -> approved | rejected
--   approved  -> superseded | withdrawn
--   superseded, rejected, withdrawn -> nothing
--
-- Only the review and withdrawal columns ever move, and each transition moves its
-- own: nothing is edited in place and nothing is deleted (binding rule 6).
-- recorded_by, reviewed_by and withdrawn_by may be nulled while the status stands:
-- that is what deleting the person's account does through the foreign key, and it
-- is how a recorder becomes "unknown", which review counts as self.
create or replace function public.guard_corporate_action_row()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  new_values jsonb;
  old_values jsonb;
  movable text[];
  col text;
begin
  if tg_op = 'DELETE' then
    raise exception 'Corporate actions are append-only and cannot be deleted; withdraw it instead'
      using errcode = '42501';
  end if;

  new_values := to_jsonb(new);
  old_values := to_jsonb(old);
  foreach col in array array['recorded_by', 'reviewed_by', 'withdrawn_by'] loop
    -- Only an account that is genuinely gone may be erased, which is what the foreign
    -- key's ON DELETE SET NULL does. The same shape as guard_company_succession_row.
    if (new_values -> col) = 'null'::jsonb
       and (old_values -> col) <> 'null'::jsonb
       and not exists (select 1 from auth.users u where u.id = (old_values ->> col)::uuid) then
      new_values := new_values - col;
      old_values := old_values - col;
    end if;
  end loop;

  if new.review_status is not distinct from old.review_status then
    if new_values is distinct from old_values then
      raise exception 'Corporate action values are immutable; record a new version to correct them'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if not (
    (old.review_status = 'pending' and new.review_status in ('approved', 'rejected'))
    or (old.review_status = 'approved' and new.review_status in ('superseded', 'withdrawn'))
  ) then
    raise exception 'Invalid review transition % -> % on corporate_actions', old.review_status, new.review_status
      using errcode = '23514';
  end if;

  movable := case new.review_status
    when 'approved' then array['review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved']
    when 'rejected' then array['review_status', 'review_reason', 'reviewed_by', 'reviewed_at', 'review_self_approved']
    when 'superseded' then array['review_status']
    else array['review_status', 'withdrawn_by', 'withdrawn_at', 'withdrawal_reason']
  end;
  if (new_values - movable) is distinct from (old_values - movable) then
    raise exception 'Corporate action values are immutable; record a new version to correct them'
      using errcode = '42501';
  end if;

  if new.review_status in ('approved', 'rejected') and (new.reviewed_by is null or new.reviewed_at is null) then
    raise exception 'A review is made by a person, at a time' using errcode = '23514';
  end if;
  if new.review_status in ('approved', 'rejected') then
    -- Rule 9, whoever drives the transition: the flag says what happened, and the
    -- switch that makes self-review impossible holds for a direct update too.
    if new.review_self_approved is distinct from (old.recorded_by is null or old.recorded_by = new.reviewed_by) then
      raise exception 'review_self_approved must say whether the reviewer is the person who recorded this action'
        using errcode = '23514';
    end if;
    if new.review_self_approved and public.setting_bool('review.require_two_person', false) then
      raise exception 'A corporate action may not be reviewed by its recorder while two-person review is on'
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
  if new.review_status = 'superseded' and not exists (
    select 1 from public.corporate_actions s
     where s.supersedes_id = old.id and s.review_status = 'approved'
  ) then
    raise exception 'A version is superseded only by an approved correction' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists corporate_actions_born_pending on public.corporate_actions;
create trigger corporate_actions_born_pending
  before insert on public.corporate_actions
  for each row execute function public.guard_corporate_action_born_pending();

drop trigger if exists corporate_actions_diff on public.corporate_actions;
create trigger corporate_actions_diff
  before insert on public.corporate_actions
  for each row execute function public.guard_corporate_action_diff();

drop trigger if exists corporate_actions_row on public.corporate_actions;
create trigger corporate_actions_row
  before update or delete on public.corporate_actions
  for each row execute function public.guard_corporate_action_row();

-- A chain has one approved head by the end of every transaction. Approval writes
-- the new head and then moves its predecessor, so the check cannot be immediate:
-- it is deferred to commit, where a chain left with two approved versions is
-- refused. Without it a direct pending -> approved by the privileged role leaves
-- the predecessor approved too, and design 6.3's per-field walk has two heads and
-- no way to choose.
create or replace function public.guard_corporate_action_one_head()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  -- NEW is the row as it was when the event was queued, which may no longer be
  -- the row (a version approved and then superseded in one transaction queued an
  -- "approved" event). The question is asked of the table as it stands at commit.
  if exists (
    select 1 from public.corporate_actions c
     where c.id = new.id and c.review_status = 'approved'
  ) and exists (
    select 1 from public.corporate_actions o
     where o.root_action_id = new.root_action_id
       and o.review_status = 'approved'
       and o.id <> new.id
  ) then
    raise exception 'A chain has more than one approved version; approving a correction supersedes the version it corrects'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

drop trigger if exists corporate_actions_one_head on public.corporate_actions;
create constraint trigger corporate_actions_one_head
  after insert or update of review_status on public.corporate_actions
  deferrable initially deferred
  for each row execute function public.guard_corporate_action_one_head();

-- ---------------------------------------------------------------------------
-- 8. Review and withdrawal
-- ---------------------------------------------------------------------------
--
-- Each re-checks the other's work. Approval locks the version it supersedes by
-- primary key and refuses unless that version is still approved: it may have been
-- withdrawn between the correction being recorded and being reviewed, and
-- approving into a withdrawn predecessor would leave a head that supersedes
-- something no longer published. Withdrawal refuses a version that has a pending
-- successor, or that successor's later approval would resurrect a withdrawn chain.

create or replace function public.review_corporate_action(
  target_action uuid,
  actor_user uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  act public.corporate_actions%rowtype;
  prev public.corporate_actions%rowtype;
  self_flag boolean;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  action_company uuid;
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not review corporate actions' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'A review decision is approved or rejected' using errcode = '23514';
  end if;

  select * into act from public.corporate_actions where id = target_action for update;
  if act.id is null then
    raise exception 'No such corporate action: %', target_action using errcode = '23503';
  end if;
  if act.review_status <> 'pending' then
    raise exception 'That corporate action has already been %', act.review_status using errcode = '23514';
  end if;
  if p_decision = 'rejected' and clean_reason is null then
    raise exception 'Say why this corporate action is being rejected' using errcode = '23514';
  end if;

  -- An unknown recorder counts as the reviewer: if the recording account has been
  -- deleted the foreign key has nulled it, and reading "someone independent checked
  -- this" out of that null asserts a second pair of eyes nobody can show.
  self_flag := act.recorded_by is null or act.recorded_by = actor_user;
  if self_flag and public.setting_bool('review.require_two_person', false) then
    raise exception 'Someone other than the person who recorded this corporate action must review it'
      using errcode = '42501';
  end if;

  if p_decision = 'approved' and act.supersedes_id is not null then
    select * into prev from public.corporate_actions where id = act.supersedes_id for update;
    if prev.review_status is distinct from 'approved' then
      raise exception 'The version this corrects is no longer published (it is %); reject this correction and record it against the current version',
        coalesce(prev.review_status, 'missing') using errcode = '23514';
    end if;
  end if;

  update public.corporate_actions
     set review_status = p_decision,
         review_reason = clean_reason,
         reviewed_by = actor_user,
         reviewed_at = now(),
         review_self_approved = self_flag
   where id = target_action;

  -- After the successor is approved, so the row guard can see it.
  if prev.id is not null then
    update public.corporate_actions set review_status = 'superseded' where id = prev.id;
  end if;

  select i.company_id into action_company from public.instruments i where i.id = act.instrument_id;
  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    'corporate_action.' || p_decision,
    jsonb_build_object(
      'corporate_action_id', target_action,
      'root_action_id', act.root_action_id,
      'company_id', action_company,
      'version', act.version,
      'from_status', 'pending',
      'to_status', p_decision,
      'reason', clean_reason,
      'review_self_approved', self_flag,
      'superseded_action_id', prev.id,
      'superseded_version', prev.version
    )
  );
end;
$$;

create or replace function public.withdraw_corporate_action(
  target_action uuid,
  actor_user uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  act public.corporate_actions%rowtype;
  waiting record;
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  action_company uuid;
begin
  if not public.may_enter_figures(actor_user) then
    raise exception 'Actor may not withdraw corporate actions' using errcode = '42501';
  end if;
  if clean_reason is null then
    raise exception 'Say why this corporate action is being withdrawn; the reason stays visible with it'
      using errcode = '23514';
  end if;
  if char_length(clean_reason) < 2 or char_length(clean_reason) > 500 or clean_reason ~ '[[:cntrl:]]' then
    raise exception 'The reason must be 2 to 500 characters with no control characters' using errcode = '23514';
  end if;

  select * into act from public.corporate_actions where id = target_action for update;
  if act.id is null then
    raise exception 'No such corporate action: %', target_action using errcode = '23503';
  end if;
  if act.review_status = 'pending' then
    raise exception 'A pending corporate action was never published; reject it instead of withdrawing it'
      using errcode = '23514';
  end if;
  if act.review_status <> 'approved' then
    raise exception 'Only an approved corporate action can be withdrawn; this one has already been %', act.review_status
      using errcode = '23514';
  end if;

  select id, version into waiting
    from public.corporate_actions
   where supersedes_id = act.id and review_status = 'pending';
  if waiting.id is not null then
    raise exception 'Version % of this action (%) is waiting for review and corrects this one; reject it first, or its approval would restore a withdrawn action',
      waiting.version, waiting.id using errcode = '23514';
  end if;

  -- Review's treatment, not entry's: withdrawing a published dividend is the most
  -- destructive act on this surface. A recorder or approver whose account is gone
  -- is nobody the withdrawer can be, so only a match refuses.
  if public.setting_bool('review.require_two_person', false)
     and (actor_user = act.recorded_by or actor_user = act.reviewed_by) then
    raise exception 'Someone other than the person who recorded or approved this corporate action must withdraw it'
      using errcode = '42501';
  end if;

  update public.corporate_actions
     set review_status = 'withdrawn',
         withdrawn_by = actor_user,
         withdrawn_at = now(),
         withdrawal_reason = clean_reason
   where id = target_action;

  select i.company_id into action_company from public.instruments i where i.id = act.instrument_id;
  insert into public.audit_logs (actor_user_id, action, details)
  values (
    actor_user,
    'corporate_action.withdrawn',
    jsonb_build_object(
      'corporate_action_id', target_action,
      'root_action_id', act.root_action_id,
      'company_id', action_company,
      'version', act.version,
      'from_status', 'approved',
      'to_status', 'withdrawn',
      'reason', clean_reason,
      'review_self_approved', act.review_self_approved
    )
  );
end;
$$;

revoke all on function public.corporate_action_undeclarable_columns() from public, anon, authenticated;
revoke all on function public.corporate_action_declarable_columns() from public, anon, authenticated;
revoke all on function public.guard_corporate_action_born_pending() from public, anon, authenticated;
revoke all on function public.guard_corporate_action_diff() from public, anon, authenticated;
revoke all on function public.guard_corporate_action_row() from public, anon, authenticated;
revoke all on function public.guard_corporate_action_one_head() from public, anon, authenticated;
grant execute on function public.corporate_action_undeclarable_columns() to service_role;
grant execute on function public.corporate_action_declarable_columns() to service_role;

revoke all on function public.review_corporate_action(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.withdraw_corporate_action(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.review_corporate_action(uuid, uuid, text, text) to service_role;
grant execute on function public.withdraw_corporate_action(uuid, uuid, text) to service_role;
