# Phase 3e — Dividends and Corporate Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a `corporate_actions` register — dividends, bonus issues, rights issues, splits and consolidations — entered as pending rows from a cited notice, approved by a person, corrected by new versions with per-field provenance, and surfaced on a rebuilt company Dividends tab.

**Architecture:** One flat `corporate_actions` table per approach A of the design: each version is immutable, cites one document (or published announcement), and declares in `changed_fields` exactly what it changes from the version it supersedes — a trigger refuses any version whose declared set disagrees with the real diff. Reads go through two `security_invoker` views: one selecting the single published row per `root_action_id`, one resolving each field to the earliest version in the approved chain at which it took its current value. The page reads one projection, following 3d.

**Tech Stack:** Next.js 16.4.6 (App Router, server components), TypeScript, Supabase Postgres with RLS, `security definer` SQL functions for every write, vitest + PGlite for database tests.

**Spec:** [docs/superpowers/specs/2026-12-02-3e-dividends-corporate-actions-design.md](../specs/2026-12-02-3e-dividends-corporate-actions-design.md) — read it alongside this plan; the plan argues from it and does not restate its reasoning.

## Global Constraints

- **Binding rules.** `AGENTS.md` rules 1–12 are binding. Code that breaks one is wrong even if it passes. The rules that bite here: 2 (provenance per field), 3 ("Pending verification", never estimated), 4 (a disclosed figure is reported; a computed one is labelled derived), 5 (predecessor history separate), 6 (nothing edited in place), 7 (no fake data), 8 (licences before display), 9 and 11 (pending rows only; a human approves; solo review flagged, not blocked).
- **Run Node, npm and vitest from PowerShell, never Git Bash.** Git Bash's lowercase `/c/` working directory makes the whole vitest suite fail spuriously.
- **Supabase CLI:** use `supabase ... --remote` against the linked project. `--db-url` is broken on CLI 3.4.0 and its error looks like a network failure but is not.
- **Any seeding runs on `sfi-dev` only**, and 3e seeds nothing at all.
- **Node** `>=24.6.0`. No new runtime dependencies; database tests run in-process on PGlite through `supabase/tests/db.ts`, which applies every migration in filename order.
- **Exact reader copy**, used verbatim: `"Pending verification"` for a missing or unverified field; `"No data yet"` for an empty register; dividend yield's existing sentence — "Dividend yield needs a share price, and so waits for a market-data licence from the Nigerian Exchange." — stays unchanged.
- **Migration naming:** `supabase/migrations/2026120200NN_<name>.sql`, continuing the existing sequence. Every migration carries a header comment explaining *why*, in the style of `202611260005_licence_before_display.sql`.
- **No new staff role.** Entry and review are gated by the existing `public.may_enter_figures(uuid)` — platform admins plus `financial_analyst`.
- **Never compute a date.** No ex-date, no date inferred from another date.
- **Verification check before any completion claim:** `npm run check` (lint, typecheck, vitest, secret scan) from PowerShell.

## Review Focus

Five input classes the spec implies but which no task's own happy-path tests would exercise. Each has a test added to the task that owns the code.

1. **A cash dividend with a gross per share but no WHT rate.** Net must read "Pending verification", not fall back to gross and not derive from a null rate. *(Task 4)*
2. **Two approved cash dividends of the same kind for the same period** — a duplicate interim, which a real register will accumulate. The reconciliation must sum both and say the kind appears twice, rather than silently double-counting or silently dropping one. *(Task 6)*
3. **An approved action on an instrument that is not approved, or that carries no verification evidence.** The action must not display: an unapproved instrument is not a published identity, and an unverified one is an identity nobody checked. *(Task 1)*
4. **A dividend declared in a currency other than the filing's** — Airtel Africa reports in USD. The reconciliation must refuse to compare and say so; it must never convert. *(Task 6)*
5. **A withdrawn action inside a period's set.** It stays visible marked withdrawn, and is excluded from the reconciliation sum. *(Task 6)*

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/202612020002_corporate_actions.sql` | Table, CHECKs, guards, RLS, `record_corporate_action`, `review_corporate_action`, `withdraw_corporate_action` |
| `supabase/migrations/202612020003_corporate_action_projection.sql` | `published_corporate_actions` and `corporate_action_field_sources` views |
| `supabase/tests/corporate-actions.test.ts` | Schema, write path, chain, projection |
| `supabase/tests/corporate-action-attacks.test.ts` | Permanent attack tests |
| `lib/corporate-actions/types.ts` | The shared types every other module in the stage names |
| `lib/corporate-actions/validation.ts` (+ test) | Desk input validation before the database sees it |
| `lib/corporate-actions/rendering.ts` (+ test) | Ratio in words, net basis label, date precision, reconciliation sentence |
| `lib/corporate-actions/provenance.ts` (+ test) | Shapes field-source view rows into a per-field map for components |
| `lib/data/corporate-actions.ts` | Reads the projection; the only query layer the pages use |
| `components/terminal/dividends-panel.tsx` | The rebuilt Dividends tab, moved out of `company-panels.tsx` |
| `components/admin/corporate-actions-desk.tsx` | Entry form, pending queue, grouped corrections view |
| `app/admin/corporate-actions/page.tsx`, `actions.ts` | Desk route and server actions |
| `app/(terminal)/companies/[slug]/dividends/page.tsx` | Modified: loads the new projection |
| `components/terminal/company-panels.tsx` | Modified: `DividendsPanel` removed, re-exported from its new home |

---

## Task 0 (stage 3e.0): Verify an instrument's identity, beside approval

`review_company` already approves the equity instrument along with its company,
by a deliberate and tested cascade. What nothing records is what the ticker was
**checked against**: `upsert_company_profile` takes no document and
`company_profile_versions` has no source columns. A corporate action keyed on an
unverified identity is the problem `AGENTS.md` names when it says a wrong ticker
is a wrong company, so this comes first. See design §6.0.

**Verification sits beside approval; it does not redefine it.**
`review_status = 'approved'` keeps its current meaning — a reader may reach this
symbol — and new `verified_*` columns carry the new one: a person checked this
identity against the NGX directory. The cascade is untouched, no 3a test moves,
and the gate that matters goes on the corporate action in Task 1, whose
predicate requires the instrument to be both approved **and** verified.

**Do not** add a CHECK requiring an approved instrument to carry evidence: the
cascade writes `approved` with none, so the next company approval would fail with
a constraint violation.

**Files:**
- Create: `supabase/migrations/202612020001_instrument_verification.sql`
- Create: `supabase/tests/instrument-verification.test.ts`
- Modify: `components/admin/company-desk.tsx`, `app/admin/companies/actions.ts`
- Modify: `AGENTS.md` ("Waiting on a person, not on code")

**Interfaces:**
- Produces: `public.verify_instrument(target_instrument uuid, actor_user uuid, p_verified_against_uri text default null, p_verified_against_document_id uuid default null, p_verified_source_page integer default null, p_verified_retrieved_at timestamptz default null, p_note text default null) returns void`, and a `verifyInstrument` server action.
- Produces on `public.instruments`, all nullable, no approved-row CHECK: `verified_by`, `verified_at`, `verification_self_approved`, `verification_note`, `verified_against_uri`, `verified_against_document_id`, `verified_source_page`, `verified_retrieved_at`.
- Consumes: `public.may_enter_figures(uuid)`, `public.setting_bool(text, boolean)`.

- [ ] **Step 1: Write the failing tests**

```ts
it("records the URL, the retrieval time and the verifier on the instrument");
it("accepts a cited document with its page instead of a URL");
it("refuses a verification citing neither a directory URL nor a document");
it("refuses a verification with no retrieval time for its evidence");
it("refuses a cited document with no page");
it("refuses a cited document that is not approved, or whose licence is unverified");
it("refuses a verified_against_uri that is not http(s)");
it("refuses a retrieval time in the future");
it("refuses an actor who may not enter figures");
it("flags verification_self_approved against the earliest profile version's author");
it("flags it when that author is unknown");
it("refuses self-verification when review.require_two_person is on");
it("writes an audit_logs row naming the instrument and company");
it("re-verifies, overwriting the evidence and auditing the previous values");

// the cascade is untouched — these pin that nothing in 3a moved
it("leaves review_company's approval cascade working, with no evidence required");
it("verifies an instrument that the cascade already approved");
```

- [ ] **Step 2: Run to verify they fail**

Run (PowerShell): `npx vitest run supabase/tests/instrument-verification.test.ts`
Expected: FAIL — function does not exist.

- [ ] **Step 3: Implement**

Add the eight nullable columns to `instruments`. The only CHECKs are shape
CHECKs, not state CHECKs: `verified_against_uri` matches `^https?://`;
`verified_against_document_id is null or verified_source_page is not null`;
`verified_retrieved_at <= now()`. **No CHECK mentions `review_status`** — see the
warning above.

`verify_instrument` enforces what a CHECK cannot: evidence is required (a URL or
a document), so is a retrieval time, and a cited document is validated the way
`guard_company_succession_sources` does — approved, licence not `unverified`. It
sets `verification_self_approved` from the `changed_by` of the earliest
`company_profile_versions` row **that carries an `ngx_symbol`** — true when that
is null — and honours `review.require_two_person`.

**Not the earliest version.** `upsert_company_profile` creates the equity
instrument inside `if clean_symbol is not null`, so the instrument comes into
existence at whichever version first supplies a ticker, which need not be
version 1. Keying on version 1 would let whoever added the ticker to an existing
company verify their own identity claim with the flag reading `false`, passing
the two-person gate — rule 9 failing exactly where the flag exists to catch it. A re-verification overwrites the evidence and writes
the previous values into `audit_logs`, which is append-only per rule 6.

**No migration verifies any instrument**: rule 11 means this is a human act, so
the eighteen are verified through the desk by a person checking them against the
NGX directory. Add the control to the company desk beside the existing review
controls, with fields for the directory URL or document, its page, and when it
was retrieved.

Then add one line to `AGENTS.md` under "Waiting on a person, not on code": the
eighteen pilot instruments must be verified against the NGX directory before any
corporate action can display, because a corporate action's published predicate
requires it and no instrument carries that evidence yet.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run supabase/tests/instrument-verification.test.ts` then `npm run typecheck`
Expected: PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add -u && git add supabase/migrations/202612020001_instrument_verification.sql supabase/tests/instrument-verification.test.ts
git commit -m "Stage 3e.0: an instrument identity can be verified, by a person"
```

---

## Task 1: The table, its constraints, and who may read it

**Files:**
- Create: `supabase/migrations/202612020002_corporate_actions.sql` (table and RLS only; functions come in Tasks 2–3)
- Create: `supabase/tests/corporate-actions.test.ts`

**Interfaces:**
- Consumes: `public.instruments`, `public.documents`, `public.announcements`, `public.source_records`, `public.is_displayable_source(uuid)`, `public.company_is_approved(uuid)`.
- Produces: table `public.corporate_actions` with the columns of design §6.1.

- [ ] **Step 1: Write the failing tests**

In `supabase/tests/corporate-actions.test.ts`, following the setup style of `supabase/tests/company-renames.test.ts`:

```ts
describe("corporate_actions shape", () => {
  it("requires a dividend_kind for a cash dividend and refuses one elsewhere");
  it("requires both ratio integers for bonus, rights, split and consolidation");
  it("refuses a ratio on a cash dividend");
  it("refuses zero or negative ratio integers");
  it("requires a period_end for a cash dividend and allows none for a split");
  it("refuses a date without its precision, and a precision without its date");
  it("accepts only day, month or year as a precision");
  it("refuses a row citing neither a document nor an announcement");
  it("refuses a cited document with no source_page");
  it("refuses a gross_per_share of zero or less");
  it("refuses a wht_rate below 0 or above 1");
  it("refuses a subscription_price on anything but a rights issue");
});

describe("corporate_actions visibility", () => {
  it("a signed-in reader sees an approved action");
  it("a signed-in reader does not see a pending or rejected action");
  it("anon sees nothing");
  // Review Focus 3
  it("a reader does not see an approved action whose instrument is not approved");
  it("a reader does not see an approved action whose instrument carries no verification evidence");
  it("a reader stops seeing an action when its source dataset's licence lapses");
  it("hides the whole action when an EARLIER version's licence lapses, not just the head's");
});
```

- [ ] **Step 2: Run them to verify they fail**

Run (PowerShell): `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: FAIL — relation `public.corporate_actions` does not exist.

- [ ] **Step 3: Write the migration**

Create the table per design §6.1 — identity and type, money, ratio, the seven date/precision pairs, provenance, version-chain and review columns. Constraint notes:

- `action_type` and `dividend_kind` paired by one CHECK; `ratio_new`/`ratio_per_existing` required exactly for the four ratio types; `subscription_price` only for `rights_issue`; `period_end` required for `cash_dividend`.
- `period_type` CHECK uses the vocabulary `financial_statements` already has — `('FY','H1','Q1','Q2','Q3','Q4','9M')` — not a dividend-specific set.
- One CHECK per date/precision pair asserting `(date is null) = (precision is null)`.
- Source CHECKs copied in shape from `company_renames`: at least one of document/announcement, and `source_page` required whenever `document_id` is present.
- Text columns (`correction_reason`, `note`, `withdrawal_reason`) get the project's standard length-and-control-character CHECK.
- `review_status` CHECK admits `pending`, `approved`, `rejected`, `superseded`, `withdrawn`.
- Indexes: `(instrument_id, period_end desc)`, `(root_action_id, version)`, and a partial index on `review_status = 'pending'` for the desk queue.

RLS: deny by default, plus one read policy for `authenticated` admitting a row only when `review_status in ('approved','withdrawn')`, its instrument is `approved` **and verified** (`verified_retrieved_at is not null`, from Task 0 — this is the gate design §6.0 moved here from the instrument itself) and belongs to an approved company, and **every source record in the published chain** passes `is_displayable_source` — not only the head version's, because §6.3 cites older versions' documents for fields that have not moved. One lapsed licence anywhere in the chain hides the whole action. Write the predicate as a `security definer` helper `public.corporate_action_is_published(uuid)`, mirroring `statement_is_published`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/202612020002_corporate_actions.sql supabase/tests/corporate-actions.test.ts
git commit -m "Stage 3e.1: the corporate actions register, and who may read it"
```

---

## Task 2: Recording an action — pending only, provenance derived

**Files:**
- Modify: `supabase/migrations/202612020002_corporate_actions.sql`
- Modify: `supabase/tests/corporate-actions.test.ts`

**Interfaces:**
- Produces:
  `public.record_corporate_action(actor_user uuid, p_instrument_id uuid, p_action_type text, p_dividend_kind text, p_period_type text, p_period_end date, p_currency char(3), p_gross_per_share numeric, p_wht_rate numeric, p_net_per_share_reported numeric, p_subscription_price numeric, p_ratio_new integer, p_ratio_per_existing integer, p_dates jsonb, p_document_id uuid, p_source_page integer, p_announcement_id uuid, p_note text, p_supersedes_id uuid default null, p_changed_fields text[] default null, p_correction_reason text default null) returns uuid`
- `p_dates` is one object keyed by date name, each value `{ "on": "2025-04-15", "precision": "day" }`; absent keys are unknown. Shape chosen so adding a date in a later phase is not a signature change.

- [ ] **Step 1: Write the failing tests**

```ts
describe("record_corporate_action", () => {
  it("writes a pending row and returns its id");
  it("sets version 1 and root_action_id to the row's own id");
  it("refuses an actor who may not enter figures (role: analyst)");
  it("accepts a platform admin and a financial_analyst");
  it("derives source_record_id from the cited document, ignoring any caller value");
  it("refuses an unapproved document");
  it("refuses a document whose licence_class is unverified");
  it("refuses an unpublished announcement");
  it("refuses a document that has no provenance record");
  it("writes an audit_logs row naming the action, root, company and version");
  it("records recorded_by and leaves review_status pending");
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts -t record_corporate_action`
Expected: FAIL — function does not exist.

- [ ] **Step 3: Implement the function**

`security definer`, `set search_path = pg_catalog, public`, in the Task 1 migration. Order of business, following `record_statement`: role check via `may_enter_figures`; instrument exists; validate the cited source exactly as `guard_company_succession_sources` does (approved document, licence not `unverified`, or published announcement); derive `source_record_id` from the document's earliest `source_records` row and raise when there is none; insert; set `root_action_id` to the new id when `p_supersedes_id` is null; write the audit row. Supersede handling is Task 3 — here, raise `not implemented` when `p_supersedes_id` is non-null so no half-path exists.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -u && git commit -m "Stage 3e.2: record a corporate action, pending, with derived provenance"
```

---

## Task 3: Versions, the declared-diff check, review and withdrawal

**Files:**
- Modify: `supabase/migrations/202612020002_corporate_actions.sql`
- Modify: `supabase/tests/corporate-actions.test.ts`

**Interfaces:**
- Produces:
  `public.review_corporate_action(target_action uuid, actor_user uuid, p_decision text, p_reason text default null) returns void`
  `public.withdraw_corporate_action(target_action uuid, actor_user uuid, p_reason text) returns void`
  `public.guard_corporate_action_row()` trigger, and the declared-diff trigger `public.guard_corporate_action_diff()`.
- Consumes: `public.setting_bool(text, boolean)`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("version chain", () => {
  it("a superseding version carries the root of the version it supersedes");
  it("numbers versions consecutively per root");
  it("requires a correction_reason on every version after the first");
  it("requires a non-empty changed_fields on every version after the first");
  it("refuses changed_fields on version 1");
  it("refuses a version that supersedes an action on another company's instrument");
  it("refuses a version that supersedes a pending or rejected version");
  // design §6.9: five columns are immutable across a chain
  it("refuses a version changing instrument_id, action_type, dividend_kind, period_type or period_end, even when declared");
  // owner change 1: one live successor per version
  it("refuses a second pending supersede of the same version");
  it("accepts a new supersede once the first was rejected");
});

describe("the declared diff", () => {
  // the owner's condition 2
  it("accepts a version declaring {payment_on} that changes only payment_on");
  it("refuses a version declaring {payment_on} that also changes gross_per_share");
  it("refuses a version declaring {gross_per_share} that changes nothing");
  it("accepts a declared gross_per_share correction with a reason that says so");
  // owner change 3: the exclusion list, spelled out and column-by-column
  it("refuses an unknown column name in changed_fields, naming it");
  it("requires declaring payment_on_precision when only the precision changes");
  it("accepts a version citing a different document without declaring provenance");
  it("refuses a version whose newly cited document is unapproved or unlicensed");
});

describe("one live successor", () => {
  // owner change 2: approval locks and re-checks the predecessor
  it("refuses approval when the superseded version was withdrawn in the meantime");
  it("refuses withdrawing a version that has a pending successor, naming the successor");
  it("allows the withdrawal once that successor is rejected");
});

describe("review and withdrawal", () => {
  it("approves a pending version and moves the superseded one to superseded in one transaction");
  it("rejects a pending version without disturbing the published one");
  it("requires a reason to reject");
  it("flags review_self_approved when the reviewer entered it");
  it("flags review_self_approved when the recorder is unknown");
  it("refuses self-review when review.require_two_person is on");
  it("withdraws an approved action, keeping it visible with its reason");
  it("refuses a withdrawal by an actor who may not enter figures");
  it("refuses a withdrawal by the recorder or approver when review.require_two_person is on");
  it("requires a reason to withdraw");
  it("refuses to withdraw a pending action");
  it("refuses to approve a withdrawn action");
  it("refuses every other transition");
  it("refuses a direct update or delete on an approved row");
  it("writes an audit row for each of approve, reject and withdraw");
  // owner change 4: the transition table is complete, and the grant backs the trigger
  it("treats superseded as terminal: nothing moves out of it");
  it("treats rejected and withdrawn as terminal");
  it("refuses a signed-in staff user setting review_status by a plain UPDATE");
  // owner addition A: no row is born approved, whoever inserts it
  it("refuses a direct insert by authenticated, on privilege, before any trigger");
  it("refuses a privileged insert of an approved row, with a sentence");
  it("refuses a privileged insert carrying reviewed_by, withdrawn_at or a true self-approval flag");
  // owner change 5: the act can be rebuilt from the audit row
  it("records from-status, to-status, the reason and review_self_approved on review");
  it("records the superseded version's id on the audit row when approval moves it");
  it("records from-status, to-status and the reason on withdrawal");
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Five pieces in the Task 1 migration:

1. **`guard_corporate_action_diff()`** — `before insert` when `supersedes_id is not null`: load the superseded row, compute the differing fields, and raise when that set differs from `new.changed_fields` in either direction, naming the offending fields.

   **The exclusion list is a named constant in the migration, not an inline expression**, and the comparison is **column by column with `IS DISTINCT FROM`** — never jsonb text equality, which would make `1.50` and `1.5` differ and a null-versus-missing key indistinguishable.

   Excluded: `id`, `root_action_id`, `version`, `supersedes_id`, `changed_fields`, `correction_reason`, every `review_*` column, `recorded_by`, the recorded/created/updated timestamps, and every `withdrawn_*` / `withdrawal_*` column.

   **Provenance is excluded too, as a recorded decision** — `document_id`, `source_page`, `announcement_id`, `source_record_id` are neither declarable nor compared, because a correction normally cites the *new* notice, so declaring the citation as a "change" would make every genuine correction fail. In exchange, a new version's cited source is validated exactly as 3e.2 validates a first version's: approved document with a page and a licence that is not `unverified`, or a published announcement. State this reasoning in the migration header.

   `changed_fields` must contain **only known column names**; an unknown name is refused with a sentence naming it. A date's `_on` and `_precision` are **separate columns**: changing either requires declaring that column by name.

2. **`guard_corporate_action_row()`** — `before update or delete`: refuse DELETE; refuse any change outside the review/withdrawal columns; permit only the transitions of design §6.4, with `superseded`, `rejected` and `withdrawn` all **terminal** — nothing moves out of any of them. A dedicated guard, not a widening of `guard_versioned_row`, which three 3c tables depend on.

   **The grant backs the trigger, not the other way round:** confirm `authenticated` holds no `update` or `delete` privilege on `public.corporate_actions`, and no `update` RLS policy exists, so a plain PostgREST `UPDATE` of `review_status` fails on privilege before the trigger is even reached. Approval then only ever happens through `review_corporate_action`, which is the only thing that records `review_self_approved` (rules 9 and 11).

3. **One live successor per version:** a partial unique index on `(supersedes_id) where review_status <> 'rejected'`. Without it, two pending corrections of v1 can both be approved and the chain forks — and the §6.3 per-field provenance walk would then have two heads with no way to choose.

   **`guard_corporate_action_born_pending()` — `before insert`, on EVERY insert**, not only when `supersedes_id` is set. A new row must be `pending`, with every `review_*`, `withdrawn_*` and `withdrawal_*` column null and `review_self_approved` false. Rule 11: no row is born approved, whoever inserts it. The privilege half of this is **already true and only needs confirming and testing** — `202612020002:229-230` revokes all from `anon` and `authenticated` then grants `authenticated` `select` alone, so a PostgREST insert fails on privilege before any trigger runs. The guard is what stops the **privileged** role from inserting an approved row directly.
4. **Lift the Task 2 `not implemented` branch:** a superseding insert inherits `root_action_id`, takes `version = old.version + 1`, requires the superseded row to be `approved`, and **requires `instrument_id`, `action_type`, `dividend_kind`, `period_type` and `period_end` to match it** — the check `record_statement` makes on its own chain, for the same reason: a different event is recorded as one, not declared into an existing chain.

5. **Review and withdrawal, each re-checking the other's work.**

   `review_corporate_action` approves or rejects, sets `review_self_approved` from `recorded_by` (unknown recorder counts as self), and honours `review.require_two_person`. On approval it selects the superseded row **`FOR UPDATE`** and **refuses unless that row is still `approved`** — it may have been withdrawn between the correction being recorded and being reviewed, and approving into a withdrawn predecessor would leave a chain whose head supersedes something no longer published. It then moves the predecessor to `superseded` in the same statement.

   `withdraw_corporate_action` takes `may_enter_figures`, requires a reason, refuses a pending row, and **refuses a version that has a pending successor**, with a sentence naming that successor and saying to reject it first — otherwise the successor's later approval would resurrect a withdrawn chain. Under `review.require_two_person` it also refuses a withdrawer who recorded or approved the action: review's treatment, not entry's, because withdrawing a published dividend is the most destructive act on this surface.

   **Both audit rows carry enough to rebuild the act** (the 3e.2 standard): the from-status, the to-status, the reason, `review_self_approved`, and — when approval moves a predecessor — that predecessor's version id.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Prove every guard by mutation**

Each mutation applied alone, the suite run, **the failing test named and the command and its output quoted**, then the migration restored and the suite re-run clean. Required mutations, at minimum:

- each transition in the table, loosened one at a time;
- the diff in both directions — **add a `review_*` column to the comparison** (the approval tests must fail) and **drop a figure column from the comparison** (the "`{payment_on}` that also moves gross" test must fail);
- drop the partial unique index (the second-pending-supersede test must fail);
- remove the `FOR UPDATE` predecessor re-check (the withdrawn-meanwhile test must fail);
- remove the pending-successor check in withdrawal (its test must fail);
- drop `guard_corporate_action_born_pending` (the privileged-insert-of-an-approved-row test must fail).

**Record this known limit in the migration header, as a limit rather than a gap.** The privileged role can still drive a legal transition — `pending → approved` — by direct UPDATE, bypassing `review_corporate_action` and therefore its self-approval recording. A trigger cannot tell its callers apart, so this is **accepted as trust in the service role, not enforced**. Phase 5's entitlements layer is where it gets revisited. Write it down; do not build around it now.

- [ ] **Step 6: Commit**

```bash
git add -u && git commit -m "Stage 3e.3: versions declare what they change; review, withdrawal, guards"
```

---

## Task 4: The reader projection, and per-field provenance

**Files:**
- Create: `supabase/migrations/202612020003_corporate_action_projection.sql`
- Modify: `supabase/tests/corporate-actions.test.ts`

**Interfaces:**
- Produces: view `public.published_corporate_actions` — one row per `root_action_id`, the `approved` or `withdrawn` version, plus `net_per_share` and `net_per_share_basis` (`'reported' | 'derived' | null`).
- Produces: view `public.corporate_action_field_sources` — `(root_action_id, field_name, from_version, document_id, source_page, announcement_id, cited_at)`.
- Both `security_invoker = true`, so RLS decides what a reader sees.

**Carried in from earlier stages — do not rediscover these:**

- **`corporate_actions` has two self-referencing foreign keys** (`supersedes_id` and `root_action_id`). PostgREST cannot guess which to traverse, so any embed of this table from another needs an explicit **`!hint`**. 3e.1's review established that `supabase/tests/postgrest-embeds.test.ts` needs no entry *yet* — it derives its pairs from the catalogue and scans `lib/data/*.ts`, which has nothing for this table — but this stage is where that changes. Add the entry and the hints together.
- **Single-headedness is enforced, not assumed.** 3e.3 added a `deferrable initially deferred` constraint trigger allowing at most one `approved` row per `root_action_id`, plus the partial unique index on `(supersedes_id) where review_status <> 'rejected'`. The per-field walk may therefore rely on exactly one published head per chain — but **assert it in a test rather than trusting it**, because the walk is where an ambiguity would surface as a silently wrong citation.
- **A null `gross_per_share` is unknown, never zero.** 3e.1 deliberately does not require a cash dividend to carry a gross figure, because the version chain exists so a partly-known action can be completed by a later notice. So `net_per_share` must be null when gross is null, just as it is when `wht_rate` is null, and nothing downstream may read a missing figure as 0.

- [ ] **Step 1: Write the failing tests**

```ts
describe("published_corporate_actions", () => {
  it("shows version 1 while version 2 is pending");            // condition 3
  it("shows version 2 once approved, and only version 2");
  it("shows a withdrawn action, marked withdrawn, with its reason");
  it("never shows a rejected version");
  it("reports net_per_share_basis 'reported' when the notice stated a net figure");
  it("derives net_per_share from gross and wht_rate, basis 'derived'");
  // Review Focus 1
  it("leaves net_per_share null, basis null, when wht_rate is absent");
  it("leaves net_per_share null when gross_per_share is absent, and never reads it as zero");
  it("shows exactly one published head per chain, and fails loudly if a chain has two");
});

describe("corporate_action_field_sources", () => {
  // the owner's condition 1, exactly as specified
  it("cites gross_per_share to the results document after a bulletin adds a payment date", async () => {
    // v1: results doc p.118 — declared_on + gross_per_share
    // v2: NGX bulletin p.2 — payment_on only, changed_fields {payment_on}
    // expect gross_per_share -> results, p.118 ; payment_on -> bulletin, p.2
  });
  it("cites a field to the version that last changed it, not the newest version");
  it("cites a twice-changed field to the later of its two changes");
  it("gives a still-null field no source at all");
  it("ignores pending versions when resolving a source");
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: FAIL — relation does not exist.

- [ ] **Step 3: Implement the views**

`published_corporate_actions`: filter to `review_status in ('approved','withdrawn')`; one row per root follows from the transitions, so no window function is needed — assert it with a `unique` index test rather than a `distinct on`. Add `net_per_share` as `coalesce(net_per_share_reported, case when gross_per_share is not null and wht_rate is not null then gross_per_share * (1 - wht_rate) end)` with the matching `net_per_share_basis`.

`corporate_action_field_sources`: unnest each version's fields to `(version, field_name, value)` via `jsonb_each_text(to_jsonb(row) - <chain and review columns>)`, then over the approved chain per `(root_action_id, field_name)` ordered by version, take the greatest version at which the value differs from the previous version's — the start of the run ending at the head — and join that version's citation. Null-valued fields at the head are excluded, so a still-unknown field has no row and the component reads "Pending verification".

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run supabase/tests/corporate-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/202612020003_corporate_action_projection.sql supabase/tests/corporate-actions.test.ts
git commit -m "Stage 3e.4: one published version per action, and a source for every field"
```

---

## Task 5: The TypeScript layer

**Files:**
- Create: `lib/corporate-actions/types.ts`
- Create: `lib/corporate-actions/validation.ts`, `lib/corporate-actions/validation.test.ts`
- Create: `lib/corporate-actions/rendering.ts`, `lib/corporate-actions/rendering.test.ts`
- Create: `lib/corporate-actions/provenance.ts`, `lib/corporate-actions/provenance.test.ts`
- Create: `lib/data/corporate-actions.ts`

**Interfaces:**
- Produces, in `lib/corporate-actions/types.ts`, the types the rest of the stage names:
  `ActionType` (`'cash_dividend' | 'bonus_issue' | 'rights_issue' | 'share_split' | 'share_consolidation'`),
  `RatioActionType` (`Exclude<ActionType, 'cash_dividend'>`),
  `DividendKind` (`'interim' | 'final' | 'special'`),
  `DatePrecision` (`'day' | 'month' | 'year'`),
  `NetBasis` (`'reported' | 'derived' | null`),
  `ActionDate` (`{ on: string; precision: DatePrecision }`),
  `CorporateActionInput`, `PublishedAction`, `DeclaredDividend`, `FiledDps`,
  `FieldSourceRow`, `FieldSource` (`{ fieldName: string; fromVersion: number; documentId: string | null; sourcePage: number | null; announcementId: string | null }`),
  `CompanyCorporateActions`.
- Produces:
  `validateCorporateActionInput(input: unknown): { ok: true; value: CorporateActionInput } | { ok: false; errors: string[] }`
  `renderRatio(newShares: number, perExisting: number, type: RatioActionType): string`
  `netBasisLabel(basis: NetBasis): string`
  `reconciliationSentence(args: { financialYear: number; declared: readonly DeclaredDividend[]; filed: FiledDps | null }): string`
  `fieldSources(rows: readonly FieldSourceRow[]): Map<string, FieldSource>`
  `corporateActionsForCompany(slug: string): Promise<CompanyCorporateActions>` in `lib/data/corporate-actions.ts`
- Consumes: `formatSourceDate` from `lib/format.ts` (the 3d.6 precision formatter); the two views from Task 4.

- [ ] **Step 1: Write the failing tests**

```ts
// rendering.test.ts
it("renders a bonus ratio as '1 new ordinary share for every 4 held'");
it("renders a split as '1 share becomes 5'");
it("renders a consolidation as '5 shares become 1'");
it("renders a rights ratio with its subscription price");
it("labels a reported net as 'as reported in the notice'");
it("labels a derived net as 'derived: gross less 10% withholding tax'");
it("prints a month-precision date as 'July 2026'");
it("says how many notices SFI holds for the year, and never claims that is all of them");
it("says a year's notices sum to the same figure the filing reports");
it("says they differ, and that these are different measures, without naming a winner");
it("sums gross per share, never a derived net");
it("compares against the company_fy_basis filing figure, not a second basis");
it("refuses to compare across currencies and says so");            // Review Focus 4
it("names a kind that appears twice in one period");               // Review Focus 2
it("excludes a withdrawn dividend from the sum and says it was withdrawn"); // Review Focus 5

// provenance.test.ts
it("maps each field to its citing document and page");
it("returns no entry for a field with no source row");

// validation.test.ts
it("rejects a cash dividend with no period end");
it("rejects a ratio type with no ratio");
it("rejects a date whose precision is missing");
it("rejects a wht_rate outside 0 to 1");
it("rejects control characters in a note or correction reason");
it("rejects a superseding input with no changed fields or no reason");
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run lib/corporate-actions`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement the four modules**

`validation.ts` mirrors `lib/financials/validation.ts` in shape and error style — it is the desk's first line, not the only one; the database repeats every check.

`reconciliationSentence` is the one with real logic. It always opens by stating what SFI holds — "SFI holds one notice for FY2024, totalling ₦1.50" — and never claims the set is complete, which is what keeps a gap in SFI's coverage from reading as a disagreement with the issuer. Then: sum **gross** per share for non-withdrawn declared dividends in the year, against the filing's DPS **on `company_fy_basis`**; equal → say they agree; different → state both and that these are different measures, declared-for-period against what the filing reported, naming neither as a correction; currencies differ → say the comparison is not made because the figures are in different currencies, and do not convert; a withdrawn dividend present → say it was excluded; a `dividend_kind` appearing twice → say it appears twice.

`lib/data/corporate-actions.ts` reads both views plus the existing filing DPS projection, returns one object per company, and follows the `panel()` result convention the Dividends page already uses.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run lib/corporate-actions`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/corporate-actions lib/data/corporate-actions.ts
git commit -m "Stage 3e.5: validation, rendering and the reconciliation sentence"
```

---

## Task 6: The Dividends tab

**Files:**
- Create: `components/terminal/dividends-panel.tsx`
- Modify: `components/terminal/company-panels.tsx` (remove `DividendsPanel`, re-export from the new module so existing imports keep working)
- Modify: `app/(terminal)/companies/[slug]/dividends/page.tsx`
- Create: `components/terminal/dividends-panel.test.ts`

**Interfaces:**
- Consumes: `corporateActionsForCompany`, `fieldSources`, `renderRatio`, `netBasisLabel`, `reconciliationSentence`, `formatSourceDate`.
- Produces: `DividendsPanel` with props `{ companyName, statements, metrics, definitions, actions, fieldSources }`.

- [ ] **Step 1: Write the failing tests**

```ts
it("renders the filing DPS table unchanged, still leading the tab");
it("renders payout ratio from the filing figures, labelled derived");
it("lists an approved cash dividend with its kind, gross, WHT and net basis");
it("lists a withdrawn dividend marked withdrawn, and leaves it out of the sum");
it("shows a dates timeline, and 'Pending verification' for a date the notice omitted");
it("shows each field's own source document and page");
it("renders bonus, rights, split and consolidation ratios in words");
it("shows a withdrawn action marked withdrawn with its reason");   // Review Focus 5
it("shows the reconciliation line for each financial year");
it("says a kind appearing twice in a period appears twice");        // Review Focus 2
it("does not compare across currencies");                           // Review Focus 4
it("says 'No data yet' when there are no approved actions and no filing DPS");
it("keeps the dividend yield sentence verbatim");
it("shows no predecessor company's dividends");                     // rule 5
it("charts the filing DPS series only");
// a guard test pinning design §6.8: the decision is that there is no adjusted
// series, so the absence is asserted rather than left to be noticed
it("publishes no bonus- or split-adjusted per-share figure anywhere on the tab");
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run components/terminal/dividends-panel.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Three sections in the order of design §6.5. Move the existing filing-DPS table and payout `Ratio` across unchanged; add the declared-dividends section with its timeline and per-field sources; add the other-actions section. Drop the sentence promising corporate actions in a later stage. Timeline is text-first and must not scroll horizontally at phone width. Update the page to load the new projection through `panel()`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run components/terminal` then `npm run typecheck`
Expected: PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add -u && git add components/terminal/dividends-panel.tsx components/terminal/dividends-panel.test.ts
git commit -m "Stage 3e.6: the Dividends tab — declared events, dates, sources, reconciliation"
```

---

## Task 7: The entry desk and the grouped corrections view

**Files:**
- Create: `app/admin/corporate-actions/page.tsx`, `app/admin/corporate-actions/actions.ts`
- Create: `components/admin/corporate-actions-desk.tsx`
- Modify: `app/admin/page.tsx` (link the desk, as the other desks are linked)

**Interfaces:**
- Consumes: `validateCorporateActionInput`, the three SQL write functions, `requirePlatformAdmin`-style session guards as the financials desk uses them.
- Produces: server actions `recordAction`, `reviewAction`, `withdrawAction`, each returning the project's existing action-result shape.

- [ ] **Step 1: Write the failing tests**

```ts
// app/admin/corporate-actions/actions.test.ts
it("refuses a caller who may not enter figures");
it("passes a valid entry to record_corporate_action and returns its id");
it("returns validation errors without calling the database");
it("offers only approved, licensed documents and published announcements as sources");
it("requires a reason and changed fields when superseding");
// design §6.9: flag, don't block — two specials in a year are legitimate
it("warns, without refusing, when a matching action already exists on that instrument");
it("requires a reason to withdraw, and surfaces the two-person refusal");
it("groups versions under one root in the corrections view, in version order");
it("says what each version added or changed, and who recorded and approved it");
it("marks a version whose recorder and reviewer are the same person");
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run app/admin/corporate-actions`
Expected: FAIL.

- [ ] **Step 3: Implement**

Desk follows `components/admin/financials-desk.tsx`: entry form with company → instrument picker, type-dependent fields (money for a dividend, ratio for the rest), the seven optional dates each with a precision select, source picker, note. A pending queue with approve/reject. A corrections view grouped by `root_action_id` per design §6.6. The desk cannot approve on write; it has no code path that sets `review_status`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run app/admin` then `npm run typecheck`
Expected: PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add -u && git add app/admin/corporate-actions components/admin/corporate-actions-desk.tsx
git commit -m "Stage 3e.7: the corporate actions desk, pending only, versions grouped"
```

---

## Task 8: Attack tests, the security gate, and the docs

**Files:**
- Create: `supabase/tests/corporate-action-attacks.test.ts`
- Modify: `docs/ARCHITECTURE_AND_DATA_MODEL.md` (3e from one line to its built scope, with the decisions and their reasons, in the style of the 3d.6 entry)
- Modify: `AGENTS.md` ("Where the build is": 3e done, 3e removed from "next", Phase 4 next)
- Modify: `docs/blueprints/SFI_ARCHITECTURE_V2.md` (§6 Phase 3 table: 3e done)

- [ ] **Step 1: Write the attack tests**

Every item in design §7's attack list, as named tests. They are permanent: they do not get deleted when they pass.

- [ ] **Step 2: Run them**

Run: `npx vitest run supabase/tests/corporate-action-attacks.test.ts`
Expected: PASS — and any that fail is a real finding to fix in the owning task's code, not in the test.

- [ ] **Step 3: Run the whole suite**

Run: `npm run check`
Expected: lint clean, typecheck clean, every test passing, no secrets found.

- [ ] **Step 4: The security gate**

Run `/security-review`, then `ecc:security-bounty-hunter`, then `/code-review high`. Fix what they find; keep anything exploitable as a permanent attack test.

- [ ] **Step 5: Update the documentation and commit**

Record in `docs/ARCHITECTURE_AND_DATA_MODEL.md` what 3e built and the four decisions that shaped it — approach A and why, the declared-diff check, per-field provenance derived not stored, reported-only per-share figures — each with its reason, as 3d.6 is recorded. Carry the nine open questions of the design §9 into the "Do not settle these in code" list.

```bash
git add -u && git commit -m "Stage 3e.8: attack tests, security gate, 3e recorded as built"
```

---

## Verification before any completion claim

Run from PowerShell, and read the output before saying anything about it:

```powershell
npm run check
```

3e is done when that passes, the security gate is clean, and the Dividends tab of a company with no approved corporate actions says "No data yet" without implying the company never paid a dividend.
