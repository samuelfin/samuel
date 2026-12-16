# Phase 9 — Data API

Phase 9 implementation provides a free, versioned, organization-keyed read API. It has no billing provider or payment flow.

## Endpoints

- `GET /api/v1/announcements` — `announcements.read`
- `GET /api/v1/financial_statements` — `financials.read`
- `GET /api/v1/economic_observations` — `economy.read`
- `GET /api/v1/public_offers` — `offers.read`
- `GET /api/openapi.json` — OpenAPI 3.1 document
- `/api/docs` — human-readable usage guide

All data functions return approved records with citations and enforce active redistribution permission independently from display permission. API keys store only SHA-256 hashes, are organization-scoped, use explicit scopes, have atomic per-minute limits, can be revoked, and are metered in append-only usage records. Creation and revocation are audited. A new secret is shown once.

The financial statements endpoint remains empty by default. Its `api.compiled_financials_enabled` setting is off until the open ownership and licensing decision is resolved.

## Rights and scope limits

No NGX prices are exposed. Company profiles and analyst-compiled financial histories are excluded while SFI's redistribution rights remain an open decision. The API only serves records for which the current source licence explicitly allows redistribution. Public-offer reader publication requirements also remain in force. Access is free with a 60-request-per-minute default; paid plans and billing are not implemented.

## Launch requirements

Before external launch, reconcile migration history and apply all outstanding migrations in order, including `202612160002_api_offer_currency.sql`, configure Supabase server credentials, confirm legal rights for every dataset, and run the phase security review. Exercise key creation, revocation, rate limits, pagination and rights changes against the deployed Supabase project. This repository test suite cannot verify deployment credentials, provider contracts, or legal rights.

## Repeatable API checks

Start the app with `npm run dev -- --hostname 127.0.0.1 --port 3100` and run
`npm run smoke:api` in another shell. The default checks require no key. They
check the guide, OpenAPI operations and a 401 bearer challenge on each resource.
A redirect to browser login fails the check. Key management still requires a
signed-in organization member with permission to manage keys.

For an authenticated run, first confirm the target deployment and its Supabase
project. Set `SFI_SMOKE_ORIGIN` to that exact trusted app origin (HTTPS, or HTTP
on loopback) and inject `SFI_SMOKE_API_KEY` from a secret store into the test
process. Use a dedicated SFI key with all four scopes, never a Supabase key.
Run the same command. Redirects are never followed. This uses up to eight
metered reads. Revoke the test key after verification.

The keyed run checks rate headers, cache policy, the default financial-history
gate, and citation fields on returned rows. It follows one cursor per dataset
when present. Empty pages do not exercise citations or pagination. Verify
rights against actual agreements and separately exercise scope denial,
revocation, quota exhaustion and licence changes in confirmed staging.
No smoke result authorizes launch.

## Next release sequence

1. Verify email signup, confirmation and document storage in development.
   The 2026-12-16 session verified all four read endpoints against `sfi-dev`
   (`heghdoakirxqkzxsczak`) through migration `202612160002`. All four temporary
   test keys were revoked. No records qualified for publication. Use
   `.env.development.local` for Next.js development. Standalone scripts that
   read `.env.local` directly still target production on this machine.
2. Review redistribution permission per source, then verify approved records,
   key lifecycle and metering in staging. The free API requires no new paid feed.
3. Complete the [pilot checklist](superpowers/plans/2026-12-14-phase6-pilot-launch.md)
   including MFA, recovery, monitoring, backups, release reviews and sign-offs.
4. Proposed Phase 10 first slice, subject to approval and customer priorities,
   is institutional team seats and SSO. Choose an identity provider with a
   pilot organization before integrating it. Treat licensed end-of-day prices
   and authorized redistribution as prerequisites for a later streaming API.
