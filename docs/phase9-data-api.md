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

Before external launch, apply `202612140005_phase9_data_api.sql` in order, configure Supabase server credentials, confirm legal rights for every dataset, and run the phase security review. Exercise key creation, revocation, rate limits, pagination and rights changes against the deployed Supabase project. This repository test suite cannot verify deployment credentials, provider contracts, or legal rights.
