# Phase 10 — Scale

Phase 10 is approved to begin. Its roadmap scope is Azure migration, institutional
team seats and SSO, real-time prices and streaming, live video broadcasts, SFI
indices, research subscriptions, and regional expansion. This phase is not
complete until each stage has its required human, rights, and deployment gates.

## Stage 10.1 — Portable container runtime

**Status: implemented in code; deployment not activated.**

- Build a standard Next.js standalone image for self-hosted/container platforms.
- Keep Vercel's normal Next.js build output unless `SFI_DEPLOYMENT_TARGET=container`
  is explicitly set at build time.
- Run the runtime container as an unprivileged OS user.
- Exclude local secrets and machine-specific state from the image build context.
- Inject environment-specific values at runtime; do not copy `.env.local` into an
  image or bake credentials into build arguments.
- Keep the same app code and Postgres/Supabase boundaries; this stage does not
  move the production database or deploy Azure resources.

## Later stages and gates

| Stage | Scope | Gate before activation |
| --- | --- | --- |
| 10.2a | SSO sign-in initiation | UI and callback are implemented behind `NEXT_PUBLIC_SFI_ENTERPRISE_SSO_ENABLED=false`. Enable only after Supabase SAML is configured, the work-email domain is registered, and `/auth/callback` is allowlisted. Supabase's project SAML SSO requires a Pro-or-higher project plan. |
| 10.2b | Institutional seats and team access | **Provisioning slice implemented:** platform-admin workspace creation, first-owner assignment, existing-account roster management, role changes and revocation use transactional audited database functions. User invitations remain in User Access and can then be assigned. Seat quotas, self-service org-admin invitations, recovery and subscription policy remain open; no quota or pricing choice is encoded here. |
| 10.3 | Real-time market stream | Signed NGX agreement covering real-time display, storage, history and redistribution; authorised-vendor status where applicable; provider adapter and kill switch. |
| 10.4 | SFI indices | Economist-approved methodology, constituents, rebalance rules, source rights and versioning. |
| 10.5 | Live video | Select and contract a streaming provider; confirm privacy, moderation and editorial review workflow. |
| 10.6 | Research subscriptions and regional expansion | Resolve customer segment, subscription terms, target markets and source-rights coverage. |
| 10.7 | Azure cutover | Confirm production project identity, region, secrets, backups, monitoring, recovery objectives and security review; deploy and verify before switching traffic. |

No stage introduces sample market data, activates an unlicensed feed, or treats
the Azure container build as a production deployment.

### Phase 10.2b provisioning behavior

- `/admin/organisations` is limited to platform administrators and requires the
  server-only Supabase secret. Server actions validate every identifier and
  role; database functions independently verify the actor and serialize owner
  changes per organisation.
- A new organisation starts with one existing account as its owner. New users
  are invited from `/admin/users` before they are added to a roster.
- Every create, add, role change and removal is recorded in the append-only
  access audit log. The last owner cannot be demoted or removed.
- There is no seat cap or payment check yet. Those depend on decisions about
  institutional terms, invitations and entitlements.

## Build and run the portable image

From the repository root:

```sh
docker build -t sfi-web:local .
docker run --rm --env-file .env.local -p 3000:3000 sfi-web:local
```

The environment file is read by Docker at runtime and is excluded from the build
context. Do not push it to a registry. Supply production secrets through the
chosen host's secret manager. The image listens on port `3000` and starts the
Next.js standalone server.

## References

- [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting)
- [Next.js standalone output](https://nextjs.org/docs/pages/api-reference/config/next-config-js/output)
- [Azure Container Apps health probes](https://learn.microsoft.com/en-us/azure/container-apps/health-probes)
- [Supabase SAML SSO for projects](https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml)
