# Phase 5 — Public Front & Accounts: Design Specification

> Updated 2026-12-14 to match the implemented scope.

## Intent

Build the public front door and free user accounts. Everyone can browse published
company profiles, announcements, research, methodology, corrections and offers
without signing in. Registration gives a free account with watchlists, saved
report links and alert rules. No payment provider is connected.

## Product boundaries

- Prices and valuation data remain hidden until the applicable display licence
  is recorded. Empty or unavailable data is labelled honestly.
- Every public figure continues to use approved, source-attributed data. Public
  surfaces do not invent market snapshots, company claims or research.
- A registered account always defaults to the free plan. Quotas are enforced in
  Postgres as well as presented in the UI.
- Alerts are saved rules only. No collection, evaluation or email delivery is
  wired in Phase 5. `EmailAdapter` is a provider-neutral boundary.
- Public corrections include announcement and editorial corrections and
  withdrawals. Whether corporate-action corrections are grouped into this log
  remains an open product decision.

## Routing

`app/(public)/` owns `/`, `/companies`, `/news`, `/ipo`, `/methodology`,
`/corrections` and `/research`, with a light public layout. The authenticated
terminal routes live in `app/terminal/` under `/terminal/*`. The proxy allows
public pages and auth routes without a session and protects terminal routes.

## Data access and security

Public loaders use the publishable Supabase key, never a service-role client.
Anonymous grants are column-limited for company, announcement and editorial
tables. RLS limits companies to approved profiles and content to published or
withdrawn rows. The IPO centre uses the existing public-offer projection and
publication predicate. Desk history, raw financial data, platform settings and
provider credentials remain inaccessible to `anon`.

Account tables use owner-only RLS. `user_tier`, `check_entitlement` and quota
lookups bind the requested user to `auth.uid()`. A database trigger serializes
workspace inserts per user and enforces free quotas for watchlists, items,
alerts and saved report links.

## Delivered surfaces

- Public homepage, company directory and summary profiles.
- Source-linked economic indicator highlights through a rights-filtered reader
  projection; market prices remain hidden without a display licence.
- Published announcements, research and offer index.
- Methodology and a public corrections/withdrawals log.
- Email signup, existing confirmation callback, editable profile and free tier.
- Watchlist CRUD and company watch action.
- Alert-rule CRUD with no delivery claim.
- Saved links to company five-year reports.
- Manual, source-linked economic calendar at `/calendar`, with a staff entry desk,
  pending review, visible self-approval flag and immutable correction versions.

## Validation

Run typecheck, lint, the complete SQL/lib test suite and production build. Keep
security and attack tests permanent. Review the final diff before merging. The
manual calendar schema is an additive migration, separate from the already
applied public-front migration.
