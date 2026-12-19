<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Source of truth

`docs/blueprints/` is the product and architecture source of truth. Consult it before changing product scope, the data model or architecture; where it and the code disagree, the blueprints are authoritative.

- `docs/blueprints/SFI_ARCHITECTURE_V2.md` — current architecture, stack and **roadmap ordering**. It supersedes earlier ordering where they conflict.
- `docs/ARCHITECTURE_AND_DATA_MODEL.md` — how that lands in this codebase: modules, boundaries, data model, phase-by-phase scope.
- `docs/blueprints/CEO_STRATEGY.md` — the CEO's strategy and company-coverage documents. Binding on **what** is covered (pilot universe, indicator sets, per-figure fields); where it names technology, V2 §11 records what this codebase does instead and why.
- `docs/blueprints/BUSINESS_AND_FUTURE.md` — longer-range direction. Brainstorm, not approved scope.

## Where the build is

**Built in code:** foundation, 2a documents, 2b announcements, 2c editorial, 3a company profiles, 3b people and leadership, 3c financial entry desk, 3d metrics and charts, 3e dividends and corporate actions, and 4 IPO centre; Phase 5 public front, sign-up, free accounts and entitlements (no payment integration, per product direction); Phase 6 launch-readiness controls and checklist; Phase 7 isolated Python collectors and pending-only ingestion boundary; and the Phase 8 explain-only AI retrieval/audit scaffold, event-impact desk and human briefing-review queue.

**Phase 8 is not launch-enabled.** The provider adapter is intentionally unconfigured; only approved, displayable evidence with an active licence that explicitly permits AI processing is eligible. The event map is empty until staff record and approve sourced events/exposures. The economist's real evaluation set, counsel's AI/privacy and provider terms, and a retention policy remain human gates. See `docs/phase8-ai-analyst.md` and `docs/AI_GOVERNANCE_AND_REGULATORY.md`.

**Waiting on people and environment:** the two NGX change-of-name bulletins must be uploaded and approved before either seeded rename can be approved or displayed; `npm run seed:renames` records only pending rows from the pilot source text. No economist has reviewed the seeded formulas, so most ratios read "Awaiting approval." The eighteen pilot instruments must be verified against the NGX directory before any corporate action or public offer can display. The ISA 2025 participation-channel question remains open and its switch stays off. Phase 6 launch gates in `docs/superpowers/plans/2026-12-14-phase6-pilot-launch.md` remain open, including production readiness, counsel, economist and design-partner sign-off. Phase 7 collection rights and provider switches remain off until their per-source approvals are recorded.

**Phase 9 Data API is implemented in code, not externally launched.** Free organization-scoped keys, explicit read scopes, revocation, rate limits, append-only usage records, citations, cursor pagination and the OpenAPI guide are present. No payment provider or NGX price feed is connected. Company financial-history redistribution remains behind a default-off setting because ownership is an open decision; all API rows also require an active source licence that expressly allows redistribution. See `docs/phase9-data-api.md`.

**Samuel Vault (sector data bank) is built in code, Stages A–E.** Sector taxonomy and pending-only rule-based auto-tagging, figure suggestions from approved-tag documents, public `/sectors` pages, AI storylines over the Phase 8 layer, and per-source collectors (CBN, NBS, issuer IR, NGX documents, OPEC and EIA reports). Every collector switch (`collector.<provider>.rights_approved`) and `sector_storylines.enabled` is off. The starting sub-sector list, storyline prompt wording and per-source collection rights are open human decisions. See `docs/superpowers/plans/2026-12-17-sector-databank.md`.

**Roadmap:** Phase 6 is preparation only, not a launched pilot; Phase 7 has no live collection enabled; Phase 8 has external generation disabled and human gates outstanding; Phase 9 has no live customer launch until rights and deployment checks are complete. Next: Phase 10 scale, following a plan and approval. Follow `docs/blueprints/SFI_ARCHITECTURE_V2.md` for ordering.

Do not start a phase that has not been approved. Plan first, show the plan, then build.

The confirmed `sfi-dev` project is `heghdoakirxqkzxsczak` under samuelfin.com. Next.js development uses the ignored `.env.development.local`. The existing `.env.local` targets production. Standalone scripts reading it directly do not inherit the Next.js development override. Never use those settings for development writes.

## Binding rules

These are not preferences. Code that breaks one of them is wrong even if it passes.

1. **Data before AI.** AI is a layer over approved data, never a source of truth.
2. **Every figure has provenance:** source, document, page, period, units, retrieval time, licence status. A figure that cannot be traced is not publishable. From 3c it also carries the **original reported figure beside the standardised one**, its currency (a naira conversion is labelled as a conversion), consolidated or company-only, audited or unaudited, restatement status and a verification date.
3. **A missing or unverified figure reads "Pending verification."** Never estimated, never interpolated, never carried forward from another year.
4. **A disclosed ratio is a reported figure, not a calculation.** NPL ratio, capital adequacy, ARPU and their kind are entered from the filing under the issuer's own definition; a number SFI divides out is a derived metric and is labelled as one.
5. **Predecessor history stays separate.** A restructured entity links to its predecessor's figures; it never splices them into one continuous series.
6. **Nothing is edited or deleted in place.** Corrections are new versions; withdrawals stay visible with a reason; audit logs are append-only.
7. **No fake data.** Empty states say "No data yet" honestly. Never seed plausible-looking figures, and never invent facts about a real company or person.
8. **Licences before display.** No NGX prices until a signed licence exists; no redistribution before authorised-vendor status.
9. **Flag, don't block.** Self-approval, self-publishing and self-review are allowed while the team is small, but recorded and visible, behind settings that enforce two-person review later. A switch, not a code change.
10. **Facts and opinion are always labelled:** reported data, calculated metrics, analyst opinion, guest opinion, AI-generated text.
11. **Approval is a human act.** An adapter, collector or model writes pending rows only — never an approved one.
12. **Security review every phase.** After every stage: full test suite, typecheck and attack tests. At the end of every phase, before merging to `main`: `/security-review`, `ecc:security-bounty-hunter`, `/code-review high`. Any stage that touches auth, RLS, permissions or payments is reviewed at that stage. Attack tests stay as permanent tests.

## Boundaries to build behind

- **Provider adapters.** Every outside service — data, OCR, LLM, email, payments — connects through one adapter holding its own credentials, licence metadata and kill switch. Never let a provider's shape reach pages or the domain.
- **Entitlements.** One layer decides what each tier may see and enforces licence limits. Arrives in Phase 5; until then, do not scatter tier checks through features.
- **Market data.** Prices sit behind a single interface so end-of-day can become real-time without touching pages.
- **AI.** Reads approved data only, cites every claim, cannot write to the core. No buy/sell/hold output until counsel clears it.

Keep the stack portable: standard Next.js, Postgres and Python, with Vercel used as a host only.

## Do not settle these in code

`docs/ARCHITECTURE_AND_DATA_MODEL.md` has the full list with what each blocks. Open questions include the first paying customer segment, how far the AI goes, priority figures and history depth, who verifies figures and who enters the 90 pilot reports, whether Growth Board segments are shown separately, and whether IR services are offered. The pilot **company list is settled** — the 18 in `SFI_ARCHITECTURE_V2.md` Appendix A — but every ticker, listing status and sector must be confirmed against the NGX directory before it is seeded, and seeding runs on `sfi-dev` only. Build around an open decision and say it is open; do not pick an answer and encode it.
