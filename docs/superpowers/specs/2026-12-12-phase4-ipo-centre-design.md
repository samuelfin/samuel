# Phase 4 — IPO Centre: Design Specification

Date: 2026-12-13 (revised)
Phase: 4
Depends on: Phase 3e (corporate actions register)
Branch: `phase-4-ipo-centre` (from `main`, after 3e merges)

---

## 1. Intent

Give readers a single place to follow every public offer on the NGX — IPOs,
rights issues, public offers for sale and supplementary share sales — from the
moment the offer opens to the allotment outcome and listing day. Every figure
on the page traces to a document and page number. No figure is estimated,
interpolated or carried forward; a missing figure reads "Pending verification."

The centre **does not recommend applying** and **SFI never collects funds**.
Participation channels are born pending like every other row, approved through
the review function with evidence of authorisation, and gated behind a settings
switch that is **off by default** until counsel answers the ISA 2025 question
(§8.7).

## 2. Goals

1. **Born-pending, versioned, reviewable.** Every table in Phase 4
   (`public_offers`, `public_offer_milestones`, `public_offer_documents`,
   `public_offer_risks`, `public_offer_participation_channels`) follows the 3e
   model: a before-insert guard that refuses any row born outside pending state,
   versioned corrections (each correction is a new row that supersedes the
   previous version), a review function, and withdrawal with a reason. No
   "update" anywhere — corrections are new versions. Self-approval is allowed
   but recorded and visible, behind the two-person-review setting that enforces
   separation later.

2. **Full figure provenance.** Every figure on an offer — fixed price or
   book-build range, units offered, minimum application size, expected proceeds
   — carries:
   - `document_id` and `source_page`
   - `original_value`, `original_currency`, `original_units`
   - `standardised_value`, `standardised_currency`, `standardised_units`
   - `is_conversion` flag (true when a currency conversion has been applied)
   - A figure that cannot be traced reads "Pending verification."

3. **Participation channels with approval.** A channel (stockbroker, receiving
   bank, e-IPO portal, registrar) is born pending, like every other row. It
   carries an evidence document and page at entry (the exchange notice, broker
   circular or regulator letter that names the channel). It is approved through
   the review function — the same `review_public_offer_channel` that approves
   any other pending row — not through a separate `approved_by` field at birth.
   Links are `https` only and validated. The page states plainly that SFI never
   collects funds and that readers should verify any channel independently.
   **Channels are behind a settings switch that is off by default** (§8.7).

4. **Two published predicates.** An IPO is for an issuer that is not yet
   listed, so NGX instrument verification cannot gate it. The published
   predicate splits:
   - **IPOs and new-issuer offers:** the offer is approved, AND the offer has
     at least one approved `public_offer_document` with role `regulator_approval`
     or `exchange_notice` (proving the offer is real), AND every source record
     in the chain passes `is_displayable_source`.
   - **Secondary offers (rights issues, supplementary share sales) by listed
     companies:** the offer is approved, AND the issuer's instrument is verified
     (the 3e gate), AND every source record in the chain passes
     `is_displayable_source`.
   Attack tests cover both paths.

5. **Prospectus library.** Each offer links to its documents (prospectus,
   abridged particulars, exchange notice, regulator approval, allotment letter)
   through `public_offer_documents`, which inherits the document review and
   licence machinery from Phase 2a.

6. **Risks as disclosed.** Risks are entered as the prospectus states them —
   category and summary with a document and page reference. SFI does not
   rephrase, rank or add risks; the display says "as disclosed in [document]."

7. **Milestone timeline.** A timeline of dated events (opening, closing,
   extension, allotment, listing) with each event versioned — a changed date
   is a new milestone row that supersedes the old one, not an edit. The
   timeline is rendered on the reader surface.

8. **Post-listing status.** After an offer closes, the offer record carries a
   `post_listing_status` (e.g. listed, withdrawn, lapsed, oversubscribed and
   listed) entered from an exchange notice or regulator communication, with
   document provenance.

9. **IPO centre index.** A reader route at `/ipo` listing every published
   offer — open, upcoming and closed — whether or not the issuer has a company
   page. The company IPO tab stays for listed issuers. Whether historical
   offers show is open question 5; build it behind a simple filter and do not
   decide it.

## 3. Non-goals / Anti-goals

- **No subscription collection.** SFI is not a broker, not a receiving agent
  and not an e-IPO portal. No "Apply" button, no payment form, no account
  number display beyond what an approved channel notice contains.
- **No subscription advice.** No language that recommends applying, no "hot
  IPO" labels, no success-rate statistics, no price targets.
- **No real-time allotment tracking.** Allotment outcome is entered from the
  official notice once published.
- **No tier checks.** Free for all authenticated readers until Phase 5.
- **No AI analysis of offers.** AI arrives in Phase 8.
- **No public homepage IPO section.** The public homepage is Phase 5 scope.

## 4. Approach

### 4.1 Data model

Each table follows the versioned-correction pattern from 3e:

**`public_offers`**: the offer record — issuer (FK to `companies`), offer type
(`ipo`, `rights_issue`, `offer_for_sale`, `supplementary`), security type
(`ordinary_shares`, `preference_shares`, `bonds`), status (`pending`,
`approved`, `rejected`, `withdrawn`), and the provenance-carrying figure
columns. `supersedes` FK for corrections. `version` integer.

**`public_offer_milestones`**: dated events — `milestone_type` (opening,
closing, extension, allotment, listing, plus a closed `CHECK` list), `on` date,
`precision` (day/month/year), `document_id`, `source_page`. Versioned: a
changed date is a new row that supersedes the old one.

**`public_offer_documents`**: offer ↔ document join with `role` (prospectus,
abridged_particulars, exchange_notice, regulator_approval, allotment_letter).
Versioned.

**`public_offer_risks`**: risk category and summary **as disclosed**,
`document_id`, `source_page`. Versioned.

**`public_offer_participation_channels`**: channel name, type (stockbroker,
receiving_bank, e_ipo_portal, registrar), link (nullable, `https` only,
validated), `evidence_document_id` (FK to `documents`, required at entry),
`evidence_page` (required at entry). Born pending; approved through the review
function like every other row. Versioned. Gated behind a settings switch
(`show_participation_channels`, default `false`). Only a `platform_admin` can
change this switch, and every change is written to the audit log with who
changed it, when and why.

### 4.2 Guards and triggers

Each table gets:
- A `guard_<table>_born_pending` before-insert trigger: refuses any row not
  born in `pending` state.
- A `guard_<table>_row` trigger: refuses DELETE, checks transition rules,
  enforces immutability on sealed fields (the same pattern as
  `guard_corporate_action_row`).
- A `guard_<table>_diff` trigger on corrected rows: the declared change set
  must match what actually changed (the 3e declared-diff pattern).

### 4.3 Review function

`review_public_offer(p_id, p_decision, p_reason)` and per-child-table review
functions (including `review_public_offer_channel`), following the same pattern
as `review_corporate_action`. Self-review is recorded (the reviewer is the same
as the author) and flagged, behind the two-person-review setting.

### 4.4 Reader projection views — two published predicates

`reader_public_offers`, `reader_public_offer_milestones`, etc. — views with
`security_invoker` that apply a published predicate.

**For IPOs and new-issuer offers** (`offer_type = 'ipo'` or issuer has no
verified instrument):
- The offer is approved.
- The offer has at least one approved `public_offer_document` with role
  `regulator_approval` or `exchange_notice`.
- Every source record in the chain passes `is_displayable_source`.

**For secondary offers** (`rights_issue`, `offer_for_sale`, `supplementary` on
a listed company):
- The offer is approved.
- The issuer's instrument is verified (the 3e gate).
- Every source record in the chain passes `is_displayable_source`.

Channels are additionally filtered: only approved channels, and only when
the `show_participation_channels` setting is `true`.

### 4.5 Entry function

`record_public_offer(...)` — a `security definer` function that validates
inputs, checks `may_enter_figures(auth.uid())`, and inserts a pending row.
Similar `record_public_offer_milestone`, `record_public_offer_risk`,
`record_public_offer_channel` functions. The channel entry function requires
`evidence_document_id` and `evidence_page`.

### 4.6 Link validation

The `https`-only constraint on participation channel links is a `CHECK`
constraint: `link IS NULL OR link ~ '^https://'`. The entry function also
validates the URL structure.

## 5. Conditions

- The 3e branch must be merged into `main` before Phase 4 begins.
- The document and source-record machinery from Phases 2a/3c is reused — no
  new document tables.
- The `may_enter_figures` gate from 3c is reused.
- The `is_displayable_source` function from 3c is reused.

## 6. Testing

### 6.1 Unit tests (vitest + PGlite)

Each table gets tests exercising:
- Happy-path record, correct, review, withdraw.
- Born-pending guard rejection.
- Declared-diff guard rejection.
- Version chain integrity.
- Figure provenance completeness.

### 6.2 Application-layer tests

- Validation of offer figures, milestone dates, risk entries, channel links.
- Rendering of the milestone timeline.
- Provenance display.

### 6.3 Attack tests (permanent)

Attack tests are permanent (binding rule 12). Each test lives in the task
whose guard it exercises:

**Task 1 attack tests** (guards and RLS):
1. **Role enforcement:** `analyst` cannot enter; only `financial_analyst` and
   `platform_admin` can.
2. **Direct mutation:** INSERT/UPDATE/DELETE bypass of the entry function is
   refused; append-only.
3. **Declared-diff attacks:** declaring a field changed when it didn't, or
   changing a field without declaring it.
4. **Cross-company supersede:** an offer on company A cannot supersede an offer
   on company B.
5. **Text injection:** control characters, null bytes, SQL injection in text
   fields.
6. **Numeric boundaries:** negative price, zero units, negative proceeds.

**Task 2 attack tests** (projection views):
7. **Visibility — IPO path:** anon cannot see any offer; pending/rejected
   invisible; an IPO without an approved regulator-approval or exchange-notice
   document is invisible even when the offer itself is approved.
8. **Visibility — secondary path:** a secondary offer on an unverified
   instrument is invisible.
9. **Licence lapse:** revoking a source's displayable status hides the offer.
10. **Unapproved channel visibility:** a pending channel never reaches readers.
11. **Channel settings switch:** approved channels are invisible when
    `show_participation_channels` is `false`.
14. **Switch admin-only:** a non-`platform_admin` user cannot change
    `show_participation_channels`.

**Task 7 attack tests** (entry desk roles):
12. **Channel link injection:** non-https links, `javascript:` URIs, `data:`
    URIs.
13. **Channel without evidence:** a channel entered without
    `evidence_document_id` or `evidence_page` is rejected.

## 7. Left to the builder

- Exact column names and types — the design names the semantics, the migration
  names the columns.
- Admin page layout and form design for the entry desk.
- Whether the milestone timeline renders as a vertical list or a horizontal
  track.
- How many milestones to show before collapsing.
- Whether the `/ipo` index groups offers by status (open / upcoming / closed)
  or by date.

## 8. Open questions — not to be settled in code

1. **Issuer not in companies or the pilot universe.** An IPO is by definition a
   new listing, so the issuer may not yet be in the companies table. Whether
   Phase 4 adds companies on the fly, requires pre-registration through the
   company desk, or is limited to the pilot universe is an open decision. Build
   the FK to `companies` and leave the policy to the CEO.

2. **Secondary offers on existing companies.** Rights issues and supplementary
   share sales come from companies already listed. Whether these appear in the
   IPO centre or in the corporate actions register (or both, linked) is a
   product decision.

3. **Prospectus redistribution rights.** Prospectuses are public documents but
   may carry copyright. Whether SFI hosts full PDFs or only links to the SEC or
   exchange is a legal question.

4. **Allotment breakdown.** Whether SFI records the number of applications,
   total value, oversubscription ratio, and basis of allotment from the
   allotment letter, and how much of that is behind a future paywall.

5. **Historical offers on the /ipo index.** Whether the index shows only
   currently open and upcoming offers or also closed/listed ones. Build behind
   a simple filter; do not decide it.

6. **Who enters IPO data, and who checks it.** Until answered, every row is
   self-approved and flagged, as in 3e.

7. **Displaying participation channels may count as promoting an offer under
   ISA 2025.** The existing adviser-registration question
   (`sfi-licensing-isa-adviser.md`) applies: publishing securities analysis may
   need SEC registration, and displaying channels where a reader can apply
   could be construed as promotion. Channels are built behind a settings switch
   (`show_participation_channels`, default `false`) that stays off until
   counsel answers. The switch does not block entry or approval of channel
   rows — only their display to readers.
