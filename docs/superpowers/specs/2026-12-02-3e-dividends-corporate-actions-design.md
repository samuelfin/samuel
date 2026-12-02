# Phase 3e — Dividends and corporate actions: design

**Date:** 2026-12-02
**Stage:** 3e, the last step of Phase 3. 3a–3d are done.
**Status:** design, approved in conversation. The staged plan follows separately.

---

## 1. Intent, and why now

Phase 3 builds the company record. 3a gave it an identity, 3b its people, 3c its
reported figures, 3d the metrics and charts built on those figures. The company
page has five tabs and four of them hold something. The Dividends tab holds one
line item — `dividend_per_share` off the annual report — and a paragraph
apologising that the dates, the bonus issues and the rights arrive later. This
is that later.

A dividend is not a figure in a period. It is a **dated entitlement**: declared
on one day, qualifying holders on another, paid on a third, usually approved at
an AGM in between, and announced in two or three separate notices rather than
one. Bonus issues, splits and consolidations are the same shape — an event with
a ratio and an effective date. None of it fits the statement/period machinery
3c built, which is why it has its own register.

Why it matters commercially: dividend history is the first thing a Nigerian
investor asks about a listed company, and it is the input the CEO's strategy
names four times (history, EPS, DPS, payout ratio, dividend yield). Three of
those five are now possible. Yield is not, and says so.

---

## 2. Goals

1. A `corporate_actions` register: cash dividends (interim, final, special),
   bonus issues, rights issues, share splits and share consolidations, keyed on
   an instrument, each carrying the dates its notice gave, the money or the
   ratio, and full provenance under binding rule 2.
2. An entry desk that records **pending rows only**, from an approved document
   with a page or a published announcement, under a role that may do it, with
   self-approval flagged and never silent (rules 9, 11).
3. Corrections as new versions, withdrawals visible with a reason, audit
   append-only (rule 6) — and **per-field provenance across the version chain**,
   so each field on the page cites the document that actually contains it.
4. A Dividends tab worth reading: the reported DPS history, the declared-dividend
   events with a dates timeline, a DPS chart, payout ratio labelled as derived,
   and the other corporate actions with their ratios rendered in words.
5. Honest emptiness. The register ships with nothing in it, and every surface
   says so in the project's own words: "No data yet" where nothing was entered,
   "Pending verification" where a field is unknown, "Awaiting licence" where a
   share price is needed.
6. Tests first, attack tests kept permanently, and the stage-end security gate.

---

## 3. Non-goals

| Not in 3e | Where it lives |
|---|---|
| Dividend yield, market capitalisation, any price-based figure | After the NGX licence (V2 §11) |
| A market-wide corporate-actions calendar | Later, once the register has data |
| Corporate actions in the `/news` feed | Not planned; a dated entitlement is not an issuer communication |
| Rights-issue **outcome** — amount raised, take-up, allotment | Phase 4 `offers` |
| An adjusted (bonus/split-restated) per-share series | Open decision, §9.1 |
| Machine extraction of dividend notices | Phase 7, Python worker, into this same review queue |
| Any seeded dividend, date or ratio | Never. §4, rule 7 |
| A public corrections log page | Phase 5. 3e groups versions desk-side; that page will read the same grouping |
| A Dividends sheet in the five-year Excel/PDF download | Later, once the register holds something to export. The download keeps its four sheets |

### Anti-goals

Things that would make this a failure even if every test passed:

- A dividend history that looks complete when it is not.
- An ex-date, or any date, computed from another date and shown beside sourced ones.
- An adjusted per-share figure a reader could mistake for a reported one.
- A field shown citing a document that does not contain it.
- A half-approved version reaching a reader.

---

## 4. Constraints

All twelve binding rules in `AGENTS.md` apply. The ones that actually shape this
schema:

- **Rule 2, provenance.** Source, document, page, retrieval time, licence status,
  verification date — per field, through the chain. §6.3.
- **Rule 3, "Pending verification."** A notice that gave no payment date leaves
  the payment date unknown. Unknown reads "Pending verification", never blank,
  never a guess, never the AGM date standing in for it.
- **Rule 4, a disclosed ratio is a reported figure.** Net dividend per share is
  entered as reported where the notice states it. Where SFI computes
  gross × (1 − WHT), the result is labelled derived. Same for payout ratio,
  which 3d already labels.
- **Rule 5, predecessor history stays separate.** A successor company's Dividends
  tab shows its own actions only. A predecessor's are linked, never spliced.
- **Rule 6, nothing in place.** New versions, visible withdrawals, append-only
  audit.
- **Rule 7, no fake data.** The register ships empty and looks empty.
- **Rule 8, licences before display.** No yield. And the read-time
  `is_displayable_source` check applies to a corporate action exactly as it does
  to a figure.
- **Rules 9 and 11.** Pending rows only from any desk; a human approves; solo
  review is allowed, flagged, and switchable to two-person by setting.

Also binding on the shape:

- **A rename is not a succession** (3d.6). A renamed company keeps one
  instrument and one continuous dividend history. The former ticker is already
  a closed `instrument_identifiers` row. 3e needs no rename special case, and
  having none is the correct outcome, not an oversight.
- **Instruments are approved, but never verified against anything.**
  `review_company` approves the equity instrument along with its company, by a
  deliberate and tested cascade. What no part of 3a records is what the ticker
  was *checked against*: `upsert_company_profile` takes no document and
  `company_profile_versions` carries no source columns. Keying a published fact
  on an unverified identity is the problem `AGENTS.md` names when it says a wrong
  ticker is a wrong company, so **3e.0 adds verification beside approval**
  (§6.0), and the corporate action's published predicate requires both.
- **The desk will be empty until a person uploads bulletins.** Same shape of
  blocker as the renames: no dividend notice has been uploaded or approved, so
  nothing can be entered the day this ships. The stage delivers the register and
  the surfaces; the history follows the uploads.

---

## 5. Approaches considered

The question that picks the shape: a dividend's dates do not all arrive at once.
Declaration and gross per share come with the results; qualification and closure
of register often come in a separate NGX bulletin; the payment date sometimes
follows the AGM. So what happens when the payment date arrives three weeks after
a person approved the row?

**A — Flat action row; a later notice is a new version.** One table, the dates as
columns each with its own `day|month|year` precision, one
`record_corporate_action` / `review_corporate_action` pair mirroring
`record_statement` / `review_statement`, and a later notice superseding the row
with a correction reason. One approval unit, one immutable version, one document
per version.

**B — Action header plus a `corporate_action_dates` child table.** Each date its
own row with its own kind, precision and citation. Truer to how the information
arrives, and each date independently checkable. But the pending→approved unit
stops being one row: a date approved under a still-pending header is a state
somebody has to design out, and `guard_versioned_row` does not cover it.

**C — Flat row, filling a NULL date in place** behind a trigger permitting only
`null → value`. Cheapest, and wrong: it edits an approved published row, and the
second notice's citation has nowhere to live, so a reader cannot tell which
document the payment date came from.

**Chosen: A**, with five conditions set by the project owner, written into §6.
A costs rows, which are cheap, and buys what this codebase has been consistent
about for four stages: one approval unit, one immutable version, every field
traceable to the document its version cites. B's flexibility is real but a
two-level review state is the kind of thing that becomes a security finding
rather than a feature.

---

## 6. The design

### 6.0 Instrument verification, which 3e turns out to need first

A corporate action is keyed on an instrument, and nothing has ever recorded what
an instrument's identity was checked against.

**What is actually there**, established before this was designed and after one
wrong reading of it: `review_company` approves the equity instrument along with
the company, in a deliberate cascade — "a symbol that resolves to an unapproved
instrument is a company a reader can see but cannot reach" — tested at
`company-profiles.test.ts:416`, and load-bearing for the symbol→company
resolution that `lib/data/companies.ts:243` performs for search and the
former-ticker redirect. So instruments do get approved. But
`upsert_company_profile` takes no document argument and
`company_profile_versions` has no `document_id`, `source_page` or
`source_record_id` — only `change_reason` and `changed_by`. The ticker was never
cited to anything. The approval records *who* and *when*, never *against what*.

**So 3e adds verification beside approval rather than redefining approval.**
Two concepts, two fields:

| Field | Means | Written by |
|---|---|---|
| `instruments.review_status = 'approved'` | a reader may reach this symbol | `review_company`, unchanged |
| `instruments.verified_retrieved_at` and its evidence | a person checked this identity against the NGX directory | `verify_instrument`, new |

`verify_instrument(target_instrument, actor_user, p_verified_against_uri,
p_verified_against_document_id, p_verified_source_page, p_verified_retrieved_at,
p_note)` records the NGX directory URL, or a cited document with its page,
when that evidence was retrieved, and who verified it — with the self-approval
flag and an audit entry, like every other human act in this codebase. A cited
document is validated as everywhere else: approved, licence not `unverified`.

**The gate then lives on the corporate action, not on the instrument.** The
published predicate of §6.1 requires the instrument to be both `approved` **and**
verified. Nothing in 3a changes, no shipped test moves, the symbol keeps
resolving the day a company is approved — and no dividend displays against an
identity nobody checked.

Rejected: putting a CHECK on `instruments` that an approved row must carry
evidence. It would make the next company approval fail with a constraint
violation, because the cascade writes `approved` with no evidence and has every
right to. Also rejected: breaking the approval cascade so `approved` means
verified everywhere. One concept is tidier, but it reopens a shipped phase,
changes four test files, and leaves a newly approved company's symbol
unresolvable until someone does a second, unrelated thing.

**A re-verification overwrites the evidence fields and writes the previous
values to the audit log**, which is append-only per rule 6. That keeps the
history without a second table, and the current row always says what the
identity stands on today.

**No migration verifies anything.** Rule 11: this is a human act. A person
verifies each of the eighteen against the NGX directory, which is also where the
ticker, listing status and sector are meant to be confirmed — so until that
happens the register displays nothing, and `AGENTS.md` says so under "Waiting on
a person, not on code."

### 6.1 `corporate_actions`

One table. Columns, grouped by what they are for:

**Identity and type**
- `id`, `instrument_id` not null → `instruments` (company reached through
  `instruments.company_id`; no second company column to disagree with it)
- `action_type` in `cash_dividend`, `bonus_issue`, `rights_issue`,
  `share_split`, `share_consolidation`
- `dividend_kind` in `interim`, `final`, `special` — required when
  `action_type = 'cash_dividend'`, null otherwise, enforced by CHECK
- `period_type` and `period_end date`, where `period_type` uses the vocabulary
  `financial_statements` already has — `FY`, `H1`, `Q1`–`Q4`, `9M` — and not a
  dividend-specific set. Two vocabularies for one concept is how a reconciliation
  silently fails to match a period. The financial
  period the action relates to. Required for a cash dividend, because that is
  what lets the reconciliation line in §6.5 line an event up against the
  filing's DPS. Null for a split or consolidation, which relate to no period.

**Money (cash dividend, and the subscription price of a rights issue)**
- `currency char(3)` — as the notice states it
- `gross_per_share numeric` — positive
- `wht_rate numeric(5,4)` — the rate the notice states, as a fraction
  (`0.1000` = 10%), nullable because not every notice states one
- `net_per_share_reported numeric` — **only** when the notice states a net
  figure. Where it is null and both gross and rate are present, the reader
  surface shows a derived net, labelled derived (rule 4). The arithmetic lives
  in the projection view, not in a column and not in the page, following 3d's
  decision that calculation belongs in the database so there is nowhere for a
  second implementation to drift.
- `subscription_price numeric` — rights issue only

**Ratio (bonus, rights, split, consolidation)**
- `ratio_new integer`, `ratio_per_existing integer`, both positive, required for
  those four types and null for a cash dividend. Two integers, so
  "1 new ordinary share for every 4 held" is **rendered** and never parsed out
  of a string.

**Dates — seven, each with its own precision**
`declared_on`, `qualification_on`, `closure_on`, `agm_on`, `payment_on`,
`rights_open_on`, `rights_close_on`, each with a sibling
`*_precision` in `day`, `month`, `year`, and a CHECK that the precision is
present exactly when the date is. Precision follows 3d.6: `formatSourceDate`
prints "9 July 2026", "July 2026" or "2026" rather than inventing a day.

Every date is nullable, and a null date reads "Pending verification". **No date
is ever computed from another.** In particular SFI does not compute an ex-date:
Nigerian notices variously say qualification date, closure of register and
ex-date, the mapping between them is not something this repo should decide, and
a computed date presented beside sourced ones would be indistinguishable from
one. §9.8.

**Provenance**
- `document_id` + `source_page`, or `announcement_id` — at least one, with the
  page required whenever a document is cited. The same CHECK pair
  `company_renames` uses, for the same reason: "somewhere in this filing" is not
  a citation anybody can check.
- `source_record_id` — derived inside the recording function from the cited
  document, never accepted from the caller, so an action cannot cite one
  document and carry another's provenance. This is how `record_statement` does
  it. Retrieval time and licence status come through it.
- Verification date is `reviewed_at`, as in 3c. No new column: the date a person
  approved it *is* the date it was verified, and a second column would be a
  second answer to one question.

**Version chain and review**
- `version integer`, `supersedes_id`, `root_action_id uuid not null`,
  `correction_reason`, `changed_fields text[]`
- `review_status` in `pending`, `approved`, `rejected`, `superseded`,
  `withdrawn`
- `recorded_by`, `reviewed_by`, `reviewed_at`, `review_self_approved`,
  `withdrawn_by`, `withdrawn_at`, `withdrawal_reason`, `created_at`

`root_action_id` is the first version's id, stored rather than walked. It is
what makes the grouped corrections view of §6.6 one indexed query instead of a
recursive CTE per read, and v1 sets it to its own id inside the recording
function.

### 6.2 Condition 2 — a version declares what it changes, and the database checks

`changed_fields` is null on v1 (everything came from v1's document) and, for
every later version, a non-empty array naming the fields that differ from the
version it supersedes. A trigger computes the actual diff and **raises if the
declared set and the real set disagree, in either direction**.

This is the whole of condition 2, and it is stronger than a review convention: a
"dates announced" version that also moves gross DPS is refused outright, because
`gross_per_share` turns up in the computed diff and not in the declared one. A
version that genuinely corrects DPS is recorded by declaring it, which forces
`correction_reason` to say so, which is what the reader sees.

`correction_reason` is required on every version after v1.

### 6.3 Condition 1 — per-field provenance, derived from the chain

Each field on the reader surface cites **the earliest version in the chain at
which it took its current value**. Derived at read time from the chain, never
duplicated into storage.

In SQL: over the approved chain ordered by version, a field's citing version is
the first version of the maximal run of consecutive versions, ending at the
current one, in which that field's value is unchanged. Standard gaps-and-islands,
one window pass, exposed as a view keyed on `root_action_id` and field name
alongside the value projection.

Worked example, which is also the test the owner specified:

| | v1 (results, p.118) | v2 (NGX bulletin, p.2) | Reader sees |
|---|---|---|---|
| `declared_on` | 2025-02-27 | unchanged | cited to the results, p.118 |
| `gross_per_share` | ₦2.50 | unchanged | cited to the results, p.118 |
| `payment_on` | null | 2025-04-15 | cited to the bulletin, p.2 |

v2's `changed_fields` is `{payment_on}`, its `correction_reason` says the payment
date was announced, and **no field is shown citing a document that does not
contain it** — which is the invariant, and the thing the test pins.

A field still null at the head of the chain has no source and reads "Pending
verification"; it is not attributed to the latest version for want of anywhere
else to put it.

### 6.4 Condition 3 — a pending version is invisible

The reader projection selects, per `root_action_id`, the single row whose
`review_status` is `approved` or `withdrawn`. While v2 is pending, v1 is that
row, and the reader sees v1 whole. When v2 is approved, v1 moves to `superseded`
in the same transaction. A rejected version never becomes visible and never
disturbs the published one.

The per-field provenance of §6.3 is computed over the **approved** chain only
(`approved` plus `superseded` plus `withdrawn`), so a pending version cannot
reach the reader even as a citation.

Transitions, enforced by a guard written for this table rather than by widening
the shared `guard_versioned_row` — three 3c tables depend on that function and
none of them has a withdrawal:

```
pending   -> approved | rejected
approved  -> superseded | withdrawn
withdrawn -> (terminal)
rejected  -> (terminal)
```

A withdrawal keeps the row visible, marked withdrawn, with its reason, exactly
as 2b does for an announcement. Withdrawing a pending row is refused — reject it
instead. Approving a withdrawn row is refused.

### 6.5 The Dividends tab

Three sections, in this order, plus the note that is already there.

**1. Dividend per share, as reported in the filings.** Unchanged from 3d, and it
stays the record. Payout ratio stays unchanged too, still dividing the filing's
DPS by the filing's EPS, still labelled derived. The settled decision: the
audited filing is the dividend record, and the notices sit beside it.

**2. Declared dividends, as announced.** One row per published cash dividend —
approved, **or withdrawn and marked as withdrawn with its reason**, as 2b does
for an announcement. Each row carries kind, gross per share, WHT rate, net per
share with its basis labelled (`as reported in the notice` or
`derived: gross × (1 − WHT)`), the dates as a timeline, and the source for each
field from §6.3.

Then a **reconciliation line** per financial year. It states what SFI holds and
never claims the set is complete:

> SFI holds one notice for FY2024, totalling ₦1.50; the filing reports ₦4.00.
> These are different measures, and this may not be every notice.

That wording is the whole mechanism. The register has no way to know that every
notice for a year is in — a claim about an absence is the hardest kind to source
— so the line never asserts it, and a reader cannot mistake a gap in SFI's
coverage for a disagreement with the issuer. Where the figures agree it says so;
where they differ it states both and that these are different measures, declared
for a period against what a filing chose to report, with neither presented as
correcting the other.

Three rules the line follows, settled rather than left to the builder:

- **Gross only.** The notices side sums gross per share. A derived net must never
  enter a comparison that is otherwise reported-against-reported.
- **One basis.** The filing side uses `company_fy_basis`, the same
  consolidated/currency basis 3d's metrics use, so a company reporting both a
  consolidated and a company-only DPS gives one answer rather than two.
- **A withdrawn dividend is excluded from the sum**, and the line says it was
  excluded. The withdrawal stays visible per rule 6; the total stays a number
  nobody has to discount in their head.

**3. Other corporate actions.** Bonus issues, rights issues, splits and
consolidations, with the ratio rendered in words, the subscription price where
there is one, their dates and their sources.

**The DPS chart** plots the filing-reported series, the one that leads the tab.
One series on one axis: a second, declared-basis line would read as a
disagreement to be resolved rather than a different measure, and the
reconciliation line already says the true thing in words. *(My call, not the
owner's.)*

**Dividend yield** keeps the existing sentence: it needs a share price and so
waits for an NGX market-data licence.

**Empty states.** No approved actions at all: the existing "No data yet"
paragraph, minus the promise that corporate actions arrive later, since they
just did. Actions present but a field unknown: "Pending verification".

**Predecessor companies** (rule 5): the tab lists this company's own actions
only. Where a succession exists, the predecessor is linked, and its dividends
are not drawn into the series or the chart. Whether to surface a predecessor's
dividend record as its own linked panel is open, §9.5.

### 6.6 Condition 4 — the corrections view groups a chain

The desk shows one entry per `root_action_id`, expandable into its versions in
order, each line saying what that version added or changed (from
`changed_fields`), which document it cited, who recorded and who approved it,
and whether that was the same person. A three-version dividend reads as one
dividend that learned two more things, not as three unrelated rows.

There is no public corrections page in the repo today — V2 §9 item 9 proposes
one and Phase 5 owns it. The grouping is built desk-side now, shaped so that
page can read it unchanged.

### 6.7 The entry desk

`app/admin/corporate-actions/`, its own desk rather than a section of the
financials desk: the source is a notice, not a statement template, there is no
line catalogue involved, and `financials-desk.tsx` is already long. It follows
the existing desk patterns — server actions, a company and instrument picker, a
source picker, a pending queue, a review control.

**Who may use it:** `may_enter_figures` — platform admins and the
`financial_analyst` role. *(My call.)* A corporate action is a figure with dates
on it, entered by whoever enters figures; introducing a fifth staff role for one
desk would be a permission surface to secure in exchange for nothing. Noted as a
one-line change if the owner wants it separate.

**The source picker offers only sources the database will accept** — approved
documents whose licence is not unverified, and published announcements — because
offering an analyst a source that is then refused as a bare constraint violation
is the failure `guard_company_succession_sources` was written to prevent.

**Pending only.** The desk cannot approve on write. `review_corporate_action`
approves or rejects, records `review_self_approved` when the reviewer is the
recorder or the recorder is unknown, and refuses self-review when
`review.require_two_person` is on — the same reasoning as `review_statement`,
including that an unknown recorder counts as self-review rather than as
independent eyes nobody can show.

Every record, review, supersede and withdrawal writes an `audit_logs` row with
the action id, the root, the company, the version and the self-approval flag.

### 6.8 Adjustments for bonus issues and splits

**3e shows reported per-share figures only. There is no adjusted series.**

A bonus issue or a split makes a pre-event DPS and a post-event DPS
incommensurable, and the usual fix is to restate the history by the cumulative
ratio. That restatement is arithmetic SFI performed, so under rule 4 it is a
derived metric, and under 3d's settled design a derived metric is a versioned
definition with a plain-language statement, an owner and an approver. No
economist has approved anything in the library yet; most ratios on the Ratios tab
read "Awaiting approval" by design. Shipping an adjusted series here would route
around that gate for the one metric where a silent adjustment is hardest for a
reader to notice.

The schema records everything an adjustment needs — the ratio as two integers and
the effective date — so the definition can be added later without a migration.
Whether SFI ever publishes one, and whether it would be the default or a toggle
beside the reported series, is open: §9.1.

### 6.9 Settled during the builder check

A fresh engineer planned from this document and reported what they would have had
to guess. Four answers were the owner's and are written into §6.0, §6.4, §6.5 and
§3. These four are my calls, recorded here so they can be overruled on sight.

**The licence check covers every source record in the published chain.** §6.3
deliberately cites older versions' documents for fields that have not moved, so
an action has a chain of source records, not one. If any of them loses its
licence the **whole action stops displaying**. The alternative — suppressing just
the fields cited to the lapsed document — leaves a dividend on the page with its
gross per share blanked, which is a misleading artifact rather than a safe
degradation, and it puts rule 8 inside the provenance view where it is far easier
to get wrong than in a row-level predicate.

**Five columns are immutable across a version chain:** `instrument_id`,
`action_type`, `dividend_kind`, `period_type`, `period_end`. A declared
correction may not turn an interim into a final, or a cash dividend into a bonus
issue — that is a different event, recorded as one. `record_statement` already
guards its own chain this way; the §6.2 diff trigger does not give it, because a
declared change is still a change.

**Duplicate roots are flagged, not forbidden.** There is no unique key on
instrument, type, kind and period, because two special dividends in one year, or
two bonus issues, are legitimate events. Instead the desk warns when a matching
action already exists on that instrument, and the reconciliation line names a
kind that appears twice in a period. That is rule 9 — flag, don't block — applied
to a case where a constraint would refuse real data.

**Withdrawal takes the same permission as recording:** `may_enter_figures`,
always audited, and refused when `review.require_two_person` is on and the
withdrawer is the person who recorded or approved it. Withdrawing a published
dividend is the most destructive act on this surface, so it gets review's
two-person treatment rather than entry's.

---

## 7. Testing

Written first, in the project's existing homes and style.

**Database** — `supabase/tests/corporate-actions.test.ts`
Shape and CHECKs per type; dividend kind required for a cash dividend and
refused elsewhere; ratio required for the four ratio types; date/precision
pairing; source and page CHECKs; `source_record_id` derived not accepted;
version chain and `root_action_id`; the declared-diff trigger in both directions;
the §6.3 worked example exactly as specified; pending v2 invisible while v1
publishes; every transition in §6.4, legal and illegal; withdrawal visible with
its reason; audit rows written for each operation; self-approval flag set and the
two-person setting enforced.

**Attack tests, kept permanently** — `supabase/tests/corporate-action-attacks.test.ts`
- anon and signed-in readers cannot see `pending` or `rejected` actions
- an action whose source dataset's licence has lapsed stops displaying
  (`is_displayable_source` at read time)
- the `analyst` role can neither record nor review; `financial_analyst` and
  platform admin can
- recording refused against an unapproved document, an unverified-licence
  document, a document with no page, an unpublished announcement
- direct `update` or `delete` on an approved row refused (append-only)
- `review_status`, `reviewed_by`, `review_self_approved` cannot be written
  through PostgREST, bypassing the review function
- a v2 whose `changed_fields` hides a changed `gross_per_share` is refused
- an action cannot supersede one belonging to another company's instrument
- control characters and overlong text in `correction_reason`, `note`,
  `withdrawal_reason`
- negative or zero gross per share; zero or negative ratio integers; WHT outside
  0–1; numeric overflow
- cross-company read through a PostgREST embed (the `postgrest-embeds` pattern)
- injection through every desk server-action input

**Unit** — `lib/corporate-actions/`
`validation.test.ts` (input validation, mirroring `lib/financials/validation.ts`),
`provenance.test.ts` (field-source resolution over synthetic chains, including
all-null, single-version, and a field that changes twice),
`rendering.test.ts` (ratio in words, net-basis label, date precision,
"Pending verification", the reconciliation sentence).

**Gate at the end of the stage:** `/security-review`,
`ecc:security-bounty-hunter`, `/code-review high`. Findings fixed, and anything
exploitable kept as a permanent attack test.

---

## 8. Left to the builder

- Exact column order, index choices and constraint names, following the
  conventions already in `supabase/migrations/`.
- Whether the field-source resolution is one view or a view plus a function,
  and how it is joined into `lib/data/` — as long as the page reads one
  projection, per 3d.
- Component decomposition in `components/terminal/` and
  `components/admin/`, following `company-panels.tsx` and
  `financials-desk.tsx`.
- Timeline presentation. Text-first, legible at phone width, following the
  existing panel styles rather than introducing a chart library for it.
- The wording of every empty state and label, in the register's voice: plain,
  specific, never apologetic about missing data.

## 9. Open questions — not to be settled in code

1. **Adjusted vs reported per-share history.** 3e ships reported only (§6.8).
   Whether SFI ever publishes a bonus/split-adjusted series, whether it is the
   default or a labelled alternative, and who owns the definition, is for the
   CEO and the economist. The blueprints do not address it.
2. **Withholding tax beyond the headline rate.** 10% is statutory, but treaty
   rates, FIRS exemptions and dividends out of pioneer profits all differ. 3e
   records the single rate the notice states. Whether SFI ever records a
   per-holder-class breakdown is unsettled, and is partly a tax-advice question.
3. **May an NGX corporate-action bulletin be republished at all?** Rule 8 is
   framed around prices. `documents.licence_class` exists and the read-time gate
   works, but nobody has confirmed the terms for NGX bulletins. This blocks
   display, not the build.
4. **Scrip and stock dividends** — a dividend paid in shares. Not in the data
   model's type list, and whether any of the pilot eighteen used one in
   FY2021–FY2025 is unchecked. The type list is deliberately closed; adding one
   is a migration with a test.
5. **A predecessor's dividend record on a successor's tab.** Rule 5 forbids
   splicing and permits linking. Whether to surface a linked panel is a product
   call nobody has made.
6. **Who enters these, and who checks them.** V2 §12 items 4 and 9, unchanged.
   Until answered, every row will be self-approved and flagged.
7. **Does the dividend record count toward the coverage score?** 3d's score
   measures figure-years. Adding corporate actions changes what the score means
   and what it directs an analyst to do. Not settled in the blueprints.
8. **Qualification date, closure of register, ex-date.** Nigerian notices use
   all three, not always consistently. 3e records what a notice says and computes
   nothing. The mapping between the terms needs the financial lead's confirmation
   before any surface claims they are the same thing.
9. **The public corrections log** (V2 §9 item 9): whether corporate actions
   appear on it, and whether a version chain or a company leads the grouping.
   Phase 5.
