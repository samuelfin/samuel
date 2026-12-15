# Phase 5 — Public Front & Accounts: Staged Plan

> Written 2026-12-14.

## Stage 5.1 — Migration

One SQL migration: `202612140001_public_front_accounts.sql`.

Tables:
- `user_profiles` (user_id FK to auth.users, display_name, avatar_url, preferences jsonb, created_at, updated_at)
- `subscription_plans` (id uuid, slug text unique, name, description, is_active boolean, sort_order, created_at)
- `subscriptions` (id uuid, user_id FK, plan_id FK, status text, started_at, expires_at, cancelled_at, created_at)
- `entitlements` (id uuid, plan_id FK, feature text, quota int nullable, created_at)
- `watchlists` (id uuid, user_id FK, name, created_at, updated_at)
- `watchlist_items` (id uuid, watchlist_id FK, company_id FK to companies, added_at)
- `alerts` (id uuid, user_id FK, alert_type text, target_type text, target_id uuid, condition jsonb, is_active boolean, created_at)
- `notifications` (id uuid, alert_id FK nullable, user_id FK, channel text, subject, body, status text, sent_at, created_at)

Functions:
- `user_tier(uid uuid)` → text — returns the slug of the user's active plan, defaulting to 'free'
- `ensure_user_profile()` trigger on auth.users insert → creates a profile row
- `check_entitlement(uid uuid, feature text)` → boolean

RLS: user_profiles, subscriptions, watchlists, watchlist_items, alerts, notifications — owner only.
subscription_plans, entitlements — select to authenticated + anon (public).

Anonymous access: column-level grants and role-specific RLS for approved
companies, live announcements/editorial and the published public-offer projection.
Do not grant access to desk history, raw figures, platform settings or provider
credentials. Public-offer visibility still follows its existing published
predicate.

Seed: insert the 'free' plan row.

## Stage 5.2 — Public pages

Route group: `app/(public)/` with layout.tsx (`.pub` wrapper, light theme,
public header, nav, footer). Import `app/styles/public.css`.

Pages:
- `app/(public)/page.tsx` — homepage: market data status, news, approved company
  highlights, IPO centre, published research and licensed, source-linked economic
  observations with an honest empty state.
- `app/(public)/news/page.tsx` — published announcements and editorial items
- `app/(public)/companies/page.tsx` — company directory (approved companies)
- `app/(public)/companies/[slug]/page.tsx` — company profile summary
- `app/(public)/ipo/page.tsx` — IPO centre (published offers)
- `app/(public)/methodology/page.tsx` — public methodology
- `app/(public)/corrections/page.tsx` — public corrections log
- `app/(public)/research/page.tsx` — published editorial items
- `app/(public)/research/[slug]/page.tsx` — single article

New data loaders in `lib/data/public.ts` — read without `requireUser()` through
the publishable Supabase client, constrained by anonymous column grants and RLS.

Components:
- `components/public/public-shell.tsx` — header, nav, footer
- `components/public/public-nav.tsx` — navigation bar
- `components/public/ticker-bar.tsx` — market ticker strip

Move the former signed-in route tree to `app/terminal/`, producing `/terminal/*`
URLs so the public homepage can own `/`. Update internal terminal links and
`lib/supabase/proxy.ts` so only the public site and auth routes bypass sign-in.

## Stage 5.3 — Registration

- Add "Sign up" to the login page
- `signUp` action using `supabase.auth.signUp` with email confirmation
- `app/auth/confirm/route.ts` for email confirmation callback
- Use the existing auth callback for email confirmation and direct users to
  `/terminal` after confirmation/sign-in.
- Auto-create user_profile via trigger (from 5.1)
- Add account profile editing at `/terminal/profile`.

## Stage 5.4 — Entitlements TypeScript layer

- `lib/entitlements/check.ts` — `getUserTier()`, `checkEntitlement(feature)`
- `lib/entitlements/types.ts` — tier and feature types
- Retrofit: existing reader pages don't change behaviour (everything is free),
  but the terminal layout reads the user's tier and stores it in context for
  future gating.

## Stage 5.5 — Watchlists and saved reports

- `app/(terminal)/watchlists/actions.ts` — createWatchlist, addItem, removeItem, deleteWatchlist
- Update `app/(terminal)/watchlists/page.tsx` — show user's watchlists with companies
- `lib/data/watchlists.ts` — data loader
- Add a watch action to company pages.
- Add owner-only saved-report links with a free-tier quota and save/remove UI.

## Stage 5.6 — Alerts

- `app/(terminal)/alerts/actions.ts` — createAlert, toggleAlert, deleteAlert
- Update `app/(terminal)/alerts/page.tsx` — show user's alert rules
- `lib/data/alerts.ts` — data loader
- `lib/adapters/email.ts` — provider-neutral email adapter interface; no provider
  is configured and rules are not evaluated or delivered in this phase.

## Stage 5.7 — Validation

- `npm run typecheck`
- `npm run test`
- `npm run build`
- Security review, attack tests and high-severity code review before merging.
- No payment provider or payment adapter is wired.
- Commit as one stage or per sub-stage

## Stage 5.8 — Manual economic calendar

- Add an additive migration for source-linked scheduled events, review and
  append-only audit records, and the approved-only reader view.
- Add role-gated manual entry and review at `/admin/economic-calendar`.
- Add the public `/calendar` route and public navigation link.
- Require source URL, source title and source checked time. Entries start pending;
  corrections create a new version and require review.
- Do not add macro series ingestion or results collection; those stay frozen
  until Phase 7. Do not seed dates or events without a source.
