# Phase 4 — IPO Centre: Staged Plan

Date: 2026-12-13 (revised)
Spec: `docs/superpowers/specs/2026-12-12-phase4-ipo-centre-design.md`
Branch: `phase-4-ipo-centre` (from `main`, after 3e merges)

---

## Global Constraints

1. No "update" anywhere — corrections are new versions with `supersedes` FK.
2. Every row is born pending; a before-insert trigger enforces this.
3. Every figure carries full provenance: document, page, original and
   standardised values, currency, units, conversion flag.
4. Participation channels are born pending, approved through the review
   function with evidence document and page required at entry. Links are
   `https` only. Channels are behind a settings switch (off by default)
   until counsel answers the ISA 2025 question. The page states SFI never
   collects funds.
5. Two published predicates: IPOs need an approved regulator-approval or
   exchange-notice document; secondary offers need NGX instrument verification.
6. No tier checks — entitlements arrive in Phase 5.
7. Self-approval is allowed but recorded and visible, behind the two-person-
   review setting.
8. No language that recommends applying for an offer.
9. "Issuer not in companies or the pilot universe" is an open decision — build
   the FK to `companies` and leave the policy to the CEO.

## Review Focus

Each task is reviewed for:
- Born-pending guard on every table.
- Declared-diff guard on corrected rows.
- Figure provenance completeness (no figure without document + page).
- Channel approval enforcement (pending channels never reach readers).
- `https`-only link validation.
- Reader projection view published predicates (both paths).
- No recommendation language.

**Rule 12 — staged security reviews:** Tasks 1, 2 and 7 touch RLS,
permissions and role gates. Each gets `/security-review`,
`ecc:security-bounty-hunter` and `/code-review high` at the end of that task.
Task 9 is the final full-phase review before merging.

## File Structure

```
supabase/migrations/
  YYYYMMDDNNNN_public_offers.sql          — tables, guards, triggers, RLS,
                                             entry functions, review functions
  YYYYMMDDNNNN_public_offer_projection.sql — reader projection views

lib/public-offers/
  types.ts                                 — TypeScript types
  validation.ts                            — input validation
  validation.test.ts
  corrections.ts                           — version chain, descriptions
  corrections.test.ts
  provenance.ts                            — per-field provenance from chain
  provenance.test.ts
  rendering.ts                             — milestone timeline, risk display
  rendering.test.ts

lib/data/
  public-offers.ts                         — data loaders (desk + reader)
  public-offers.test.ts
  public-offers-desk.ts                    — desk data loader
  public-offers-desk.test.ts

app/admin/public-offers/
  actions.ts                               — server actions
  actions.test.ts
  page.tsx                                 — entry desk

app/(terminal)/companies/[slug]/ipo/
  page.tsx                                 — reader: company IPO tab

app/(terminal)/ipo/
  page.tsx                                 — reader: IPO centre index

components/terminal/
  ipo-panel.tsx                            — IPO/offers panel component
  ipo-index.tsx                            — IPO centre index component
  milestone-timeline.tsx                   — milestone timeline renderer

supabase/tests/
  public-offers.test.ts                    — PGlite migration + happy-path tests
```

---

## Task 0: Branch, spec and plan

**Files:**
- `docs/superpowers/specs/2026-12-12-phase4-ipo-centre-design.md`
- `docs/superpowers/plans/2026-12-12-phase4-ipo-centre.md`

**Steps:**
1. Create branch `phase-4-ipo-centre` from `main`.
2. Verify the test suite passes on the new branch.
3. Commit the spec and plan: "Start Phase 4: IPO centre spec and plan"

---

## Task 1: Migration — tables, guards, triggers, RLS

**Files:**
- `supabase/migrations/YYYYMMDDNNNN_public_offers.sql`
- `supabase/tests/public-offers.test.ts`

**Interfaces:**
- `public_offers` table with versioned-correction columns, figure-provenance
  columns, `supersedes` FK, `version` integer, `status` CHECK.
- `public_offer_milestones` table with milestone type CHECK, versioned.
- `public_offer_documents` table with role CHECK, versioned.
- `public_offer_risks` table with category, summary, document provenance,
  versioned.
- `public_offer_participation_channels` table with type CHECK, `link` with
  `https`-only CHECK, `evidence_document_id` and `evidence_page` (required),
  versioned. Settings switch `show_participation_channels` (default `false`),
  changeable only by `platform_admin`, every change audit-logged.
- Born-pending triggers on all five tables.
- Row-guard triggers on all five tables (refuse DELETE, immutability, transition
  rules).
- Declared-diff triggers on corrected rows.
- `record_public_offer(...)` entry function (`security definer`).
- `record_public_offer_milestone(...)`, `record_public_offer_document(...)`,
  `record_public_offer_risk(...)`, `record_public_offer_channel(...)`.
  Channel entry requires `evidence_document_id` and `evidence_page`.
- `review_public_offer(...)` and per-child review functions (including
  `review_public_offer_channel`).
- RLS policies: authenticated users see offers via published predicate or staff
  role; anon sees nothing.

**Attack tests (permanent, in this task):**
1. Role enforcement: `analyst` cannot enter; only `financial_analyst` and
   `platform_admin` can.
2. Direct mutation: INSERT/UPDATE/DELETE bypass refused; append-only.
3. Declared-diff attacks: declaring a field changed when it didn't, or
   changing a field without declaring it.
4. Cross-company supersede: offer on company A cannot supersede offer on
   company B.
5. Text injection: control characters, null bytes, SQL injection in text fields.
6. Numeric boundaries: negative price, zero units, negative proceeds.
14. Switch admin-only: a non-`platform_admin` user cannot change
    `show_participation_channels`.

**Steps:**
1. Write failing PGlite tests for: table creation, born-pending guard,
   happy-path record, correct, review, withdraw, version chain, declared-diff
   guard, milestone record/correct/review/withdraw, document record/review,
   risk record/review, channel record/review with evidence.
2. Write failing attack tests 1–6.
3. Run tests → all fail (tables don't exist yet).
4. Write the migration.
5. Run tests → all pass.
6. Run `npx tsc --noEmit` → clean.
7. Run `/security-review`, `ecc:security-bounty-hunter`, `/code-review high`.
8. Fix any findings.
9. Commit: "Stage 4.1: IPO centre migration with guards and review functions"

---

## Task 2: Reader projection views

**Files:**
- `supabase/migrations/YYYYMMDDNNNN_public_offer_projection.sql`
- `supabase/tests/public-offers.test.ts` (extend)

**Interfaces:**
- `reader_public_offers` view with the two published predicates:
  - IPO path: approved offer + approved regulator-approval or exchange-notice
    document + displayable sources.
  - Secondary path: approved offer + verified instrument + displayable sources.
- `reader_public_offer_milestones` — milestones for published offers.
- `reader_public_offer_documents` — documents for published offers.
- `reader_public_offer_risks` — risks for published offers.
- `reader_public_offer_channels` — only approved channels on published offers,
  only when `show_participation_channels` setting is `true`.

**Attack tests (permanent, in this task):**
7. Visibility — IPO path: an IPO without an approved regulator-approval or
   exchange-notice document is invisible even when the offer itself is approved.
8. Visibility — secondary path: a secondary offer on an unverified instrument
   is invisible.
9. Licence lapse: revoking a source's displayable status hides the offer.
10. Unapproved channel visibility: a pending channel never reaches readers.
11. Channel settings switch: approved channels are invisible when
    `show_participation_channels` is `false`.

**Steps:**
1. Write failing tests: IPO-path visibility, secondary-path visibility,
   pending invisible, licence lapse, unapproved channel invisible, channel
   settings switch.
2. Write failing attack tests 7–11.
3. Run tests → fail.
4. Write the projection views.
5. Run tests → pass.
6. Run `/security-review`, `ecc:security-bounty-hunter`, `/code-review high`.
7. Fix any findings.
8. Commit: "Stage 4.2: Reader projection views with two published predicates"

---

## Task 3: TypeScript types and validation

**Files:**
- `lib/public-offers/types.ts`
- `lib/public-offers/validation.ts`
- `lib/public-offers/validation.test.ts`

**Interfaces:**
- Offer, milestone, document, risk, channel TypeScript types.
- Validation: offer type/security type, figure provenance completeness, date
  parsing, link validation (`https` only), milestone type, document role, risk
  category, channel evidence required.

**Steps:**
1. Write failing validation tests: valid inputs pass, missing provenance fails,
   non-https link fails, invalid types fail, channel without evidence fails.
2. Run tests → fail.
3. Implement types and validation.
4. Run tests → pass.
5. Run `npx tsc --noEmit` → clean.
6. Commit: "Stage 4.3: Public offer types and validation"

---

## Task 4: Corrections and provenance

**Files:**
- `lib/public-offers/corrections.ts`
- `lib/public-offers/corrections.test.ts`
- `lib/public-offers/provenance.ts`
- `lib/public-offers/provenance.test.ts`

**Interfaces:**
- `buildOfferCorrectionDescription(prev, next)` → human-readable description.
- `deriveOfferFieldSources(versionChain)` → per-field provenance from the chain.
- Self-review detection: reviewer === author.

**Steps:**
1. Write failing tests for correction descriptions and provenance derivation.
2. Run tests → fail.
3. Implement.
4. Run tests → pass.
5. Commit: "Stage 4.4: Corrections and per-field provenance for public offers"

---

## Task 5: Rendering — milestone timeline, risk display, provenance display

**Files:**
- `lib/public-offers/rendering.ts`
- `lib/public-offers/rendering.test.ts`

**Interfaces:**
- `renderMilestoneTimeline(milestones)` → ordered timeline entries.
- `renderOfferRisks(risks)` → grouped by category, "as disclosed" label.
- `renderOfferFigure(figure)` → original + standardised with provenance citation.
- `renderChannelDisclaimer()` → the "SFI never collects funds" statement.

**Steps:**
1. Write failing tests.
2. Run tests → fail.
3. Implement.
4. Run tests → pass.
5. Commit: "Stage 4.5: Rendering for milestone timeline, risks and figures"

---

## Task 6: Data loaders

**Files:**
- `lib/data/public-offers.ts`
- `lib/data/public-offers.test.ts`
- `lib/data/public-offers-desk.ts`
- `lib/data/public-offers-desk.test.ts`

**Interfaces:**
- Reader loader: fetch published offers for a company (IPO tab) or all
  published offers (IPO index), with milestones, documents, risks, channels.
- Desk loader: fetch all offers (including pending) for the entry desk, with
  instrument list and citable sources.

**Steps:**
1. Write failing tests.
2. Run tests → fail.
3. Implement.
4. Run tests → pass.
5. Commit: "Stage 4.6: Data loaders for public offers"

---

## Task 7: Entry desk — server actions and admin page

**Files:**
- `app/admin/public-offers/actions.ts`
- `app/admin/public-offers/actions.test.ts`
- `app/admin/public-offers/page.tsx`
- `components/admin/public-offers-desk.tsx`

**Interfaces:**
- Server actions: `recordOffer`, `recordMilestone`, `recordDocument`,
  `recordRisk`, `recordChannel`, `reviewOffer`, `withdrawOffer`,
  `correctOffer`.
- Admin page at `/admin/public-offers` gated to `financial_analyst` role.
- Entry form with provenance fields for every figure.
- Milestone entry with date and type.
- Channel entry with link validation and evidence document/page required.
- Pending queue with review buttons.
- Corrections view with version chain.

**Attack tests (permanent, in this task):**
12. Channel link injection: non-https links, `javascript:` URIs, `data:` URIs.
13. Channel without evidence: a channel entered without `evidence_document_id`
    or `evidence_page` is rejected.

**Steps:**
1. Write failing action tests.
2. Write failing attack tests 12–13.
3. Run tests → fail.
4. Implement server actions.
5. Run tests → pass.
6. Build the admin page and desk component.
7. Run `npx tsc --noEmit` → clean.
8. Run `/security-review`, `ecc:security-bounty-hunter`, `/code-review high`.
9. Fix any findings.
10. Commit: "Stage 4.7: Public offers entry desk with corrections and review"

---

## Task 8: Reader surface — IPO tab, IPO index and components

**Files:**
- `app/(terminal)/companies/[slug]/ipo/page.tsx`
- `app/(terminal)/ipo/page.tsx`
- `components/terminal/ipo-panel.tsx`
- `components/terminal/ipo-index.tsx`
- `components/terminal/milestone-timeline.tsx`

**Interfaces:**
- `/ipo` index page listing all published offers (open, upcoming, closed),
  whether or not the issuer has a company page. Historical filter built but
  the default is an open decision (§8.5).
- IPO tab on the company page showing published offers for listed issuers.
- Milestone timeline component.
- Figure display with provenance citations.
- Risk display with "as disclosed" label.
- Channel list with disclaimer (shown only when settings switch is on).
- Empty state: "No public offers recorded."

**Steps:**
1. Build the components.
2. Build the `/ipo` index page.
3. Build the company IPO tab page.
4. Run `npx tsc --noEmit` → clean.
5. Test in the browser: golden path (offer with milestones, documents, risks,
   channels), empty state, IPO without regulator doc shows nothing, secondary
   offer on unverified instrument shows nothing, channel switch off hides
   channels.
6. Commit: "Stage 4.8: IPO index, company IPO tab and components"

---

## Task 9: Final security reviews and doc updates

**Files:** (no new test files — attack tests live in Tasks 1, 2 and 7)

**Steps:**
1. Run full test suite → all pass.
2. Run `npx tsc --noEmit` → clean.
3. Run `/security-review`.
4. Run `ecc:security-bounty-hunter`.
5. Run `/code-review high`.
6. Fix any findings.
7. Update `AGENTS.md` "Where the build is" and
   `docs/ARCHITECTURE_AND_DATA_MODEL.md`.
8. Commit: "Stage 4.9: Final security reviews and doc updates"

---

## Task 10: Merge

1. Rebase on `main` if needed.
2. Run full test suite one final time.
3. Merge `phase-4-ipo-centre` into `main`.
