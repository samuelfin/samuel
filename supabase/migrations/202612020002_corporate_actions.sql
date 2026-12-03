-- Samuel Terminal — the register of dividends and corporate actions.
--
-- A cash dividend, a bonus or rights issue, a split or a consolidation is a claim
-- about what a shareholder is owed or holds, and a reader acts on it with money.
-- So a row here is not a note about a notice: it is a cited, reviewed, versioned
-- claim, and this migration makes the database hold that, not a convention.
--
-- What this migration is, and is not
-- ----------------------------------
-- It is the table, its constraints, and who may read it. Nothing writes to it yet.
-- The recording function, the version chain and its review arrive in stages 3e.2
-- and 3e.3 and append to this file; the reader projection is 3e.4. Until then the
-- table is reachable only by the privileged role, which is how its CHECKs are
-- tested.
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
-- Chains do not exist until stage 3e.3. The predicate is written for them now so
-- that no later stage has to remember to widen it.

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
