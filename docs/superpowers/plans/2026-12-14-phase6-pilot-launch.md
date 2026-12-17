# Phase 6 — Pilot Launch (~100 users): Readiness Plan

## Decision

Phase 6 is approved for preparation. A public pilot is **not launch-ready** until
all required gates below have named evidence and an owner. No external accounts
are upgraded, no users are invited, and no legal or technical approval is
represented as complete by this plan.

## Stage 6.1 — Close Phase 5 deployment

- [x] Confirmed `sfi-dev` as `heghdoakirxqkzxsczak` under samuelfin.com on
  2026-12-16. Applied migrations through `202612160002` there, including
  `202612140002_manual_economic_calendar.sql`.
- [ ] Verify the public calendar, pending queue and approval flow on development.
- [ ] Confirm email signup and confirmation on `sfi-dev` with a free account.
- [ ] Deploy the reviewed Phase 5 app and migration to production only after dev
  verification and a backup/restore check.
- [ ] Confirm hosted Supabase Auth permits email signup; the repo's
  `supabase/config.toml` controls local Supabase configuration only.
- [ ] Confirm public data remains free, with no payment provider or payment
  collection configured, per the product direction already given.

## Stage 6.2 — Production platform

- [ ] Confirm the Vercel project and upgrade to the plan required by the V2
  roadmap. Current plan is unknown.
- [ ] Upgrade Supabase production from Free to Pro. The Supabase screenshot
  supplied on 14 Dec 2026 showed the `main` production branch on Free.
- [ ] Configure and exercise monitoring, alert routing, scheduled backups and a
  restore drill. Record retention and an incident owner.
- [ ] Verify production environment variables and redirect URLs without exposing
  secrets in the repo or chat.

## Stage 6.3 — Staff and security

- **Prepared in code:** `/terminal/security/mfa` supports TOTP enrollment and
  verification; staff and platform-admin guards enforce AAL2 when
  `SFI_REQUIRE_STAFF_MFA=true`. The flag remains off until production staff have
  enrolled and recovery has been checked.
- [ ] Enroll all staff in Supabase TOTP, verify recovery procedures, then set
  `SFI_REQUIRE_STAFF_MFA=true` in the production environment. The app code gate
  is implemented; do not enable it before enrollment or staff may be locked out.
- [ ] Complete a light external penetration test; track findings and retest
  critical fixes.
- [ ] No MockSAML or test SAML connection on the production project.
- [ ] Run the phase security review and high-severity code review against the
  final release candidate.
- [ ] Verify all 18 pilot instruments against the NGX directory. No corporate
  action or public offer is publishable until its required instrument evidence
  is recorded.
- [ ] Have an economist review and approve the metric library. The existing
  interim formulas are an explicit Phase 6 launch blocker.

## Stage 6.4 — Legal and cohort

- [ ] Obtain counsel approval for reader-facing disclaimers and the applicable
  ISA 2025 boundary before launch.
- [ ] Resolve counsel's question about participation channels; the existing
  setting remains off until resolved.
- [ ] Name 3–5 design partners and define feedback collection, support owner and
  pilot exit criteria before inviting the ~100-person cohort.
- [ ] Confirm who verifies incoming figures and who enters the 90 pilot reports.

## Launch gate

Do not invite the cohort until stages 6.1–6.4 have evidence recorded. Remaining
open decisions stay open; this plan does not choose a paying customer segment,
history depth, data licence or legal position.
