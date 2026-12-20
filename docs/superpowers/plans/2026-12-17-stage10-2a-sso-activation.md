# Stage 10.2a — Enterprise SSO activation

> Plan approved. Building on `feat/phase10-sso`.

## Supabase plan requirement

Supabase SAML 2.0 SSO requires **Pro plan or above**. `signInWithSSO`
supports SAML 2.0 only. sfi-dev (`heghdoakirxqkzxsczak`) is confirmed on
Supabase Pro.

## What exists

### e4947e9 — gated enterprise SSO entry

- `lib/supabase/config.ts`: `isEnterpriseSsoEnabled()` reads
  `NEXT_PUBLIC_SFI_ENTERPRISE_SSO_ENABLED` (default `false`).
- `components/login-form.tsx`: when the flag is true, a "Continue with
  company SSO" button appears. It calls `signInWithSSO({ domain })`,
  redirecting to `/auth/callback?next=/terminal`.
- `app/auth/callback/route.ts`: exchanges the auth code for a session and
  redirects to the `next` param, with an open-redirect guard.

### 53ce6d9 — institutional team management

- `organisations`, `organisation_members` tables. Roles: owner, admin,
  analyst, viewer.
- `create_organisation_with_owner`, `manage_organisation_member` — both
  `service_role` only, audit-logged, last-owner protected.

### 202611180007 — platform_settings

- `platform_settings` table with `setting_bool(key, fallback)`.
- `set_platform_setting(key, value, actor)` — platform-admin only,
  audit-logged.
- RLS: staff/admin read, service_role write.

## What is left

### 1. Supabase Auth SAML configuration (sfi-dev only)

**Test IdP:** MockSAML (`mocksaml.com`). A real customer IdP comes when a
design partner needs it. The code is IdP-agnostic.

**MockSAML guard:** A MockSAML or test SAML connection may only ever be
registered on sfi-dev (`heghdoakirxqkzxsczak`), never on the production
project. This is documented in `.env.example` and enforced as a Phase 6
launch-gate checklist item.

**Work:**
- Enable SAML 2.0 on sfi-dev Auth Providers page.
- Register MockSAML via `supabase sso add` or the dashboard.
- Map MockSAML's test domain to the connection.

**Configuration:** `.env.development.local` only (never `.env.local`).

### 2. SSO-to-organisation mapping

**New migration: `202612170001_sso_domain_mapping.sql`**

#### Public email domain blocker

```sql
create or replace function public.is_public_email_domain(d text)
returns boolean language sql immutable as $$
  select d = any(array[
    'gmail.com','googlemail.com','outlook.com','hotmail.com','live.com',
    'yahoo.com','icloud.com','proton.me','protonmail.com','aol.com',
    'mail.com','zoho.com','yandex.com','tutanota.com','fastmail.com'
  ]);
$$;
```

#### Domain table (rule 6: no in-place edits or deletes)

```sql
create table if not exists public.organisation_sso_domains (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete restrict,
  sso_provider_id text not null check (char_length(sso_provider_id) between 1 and 200),
  domain text not null check (
    domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
    and not public.is_public_email_domain(domain)
  ),
  default_role text not null default 'viewer'
    check (default_role in ('viewer', 'analyst')),
  -- Verification (write-once: null→value only, trigger-enforced)
  verified boolean not null default false,
  verified_by uuid references auth.users (id),
  verified_at timestamptz,
  verification_method text check (verification_method is null
    or verification_method in ('dns_txt', 'admin_attestation', 'document_review')),
  verification_evidence text,
  self_verified boolean not null default false,
  -- Revocation (write-once: null→value only, trigger-enforced)
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id),
  revocation_reason text,
  -- Provenance
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (domain)
);
```

#### Write-once trigger (rule 6)

```sql
-- Verification fields (verified_at, verified_by, verification_method,
-- verification_evidence) and revocation fields (revoked_at, revoked_by,
-- revocation_reason) are write-once: null→value is allowed, any later
-- change or null-reset raises. DELETE is blocked entirely.
create or replace function public.sso_domain_write_once()
returns trigger language plpgsql as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'organisation_sso_domains rows cannot be deleted (rule 6)'
      using errcode = '42501';
  end if;
  -- Write-once: once set, cannot change
  if old.verified_at is not null and new.verified_at is distinct from old.verified_at then
    raise exception 'verified_at is write-once' using errcode = '23514';
  end if;
  if old.verified_by is not null and new.verified_by is distinct from old.verified_by then
    raise exception 'verified_by is write-once' using errcode = '23514';
  end if;
  if old.verification_method is not null and new.verification_method is distinct from old.verification_method then
    raise exception 'verification_method is write-once' using errcode = '23514';
  end if;
  if old.verification_evidence is not null and new.verification_evidence is distinct from old.verification_evidence then
    raise exception 'verification_evidence is write-once' using errcode = '23514';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'revoked_at is write-once' using errcode = '23514';
  end if;
  if old.revoked_by is not null and new.revoked_by is distinct from old.revoked_by then
    raise exception 'revoked_by is write-once' using errcode = '23514';
  end if;
  if old.revocation_reason is not null and new.revocation_reason is distinct from old.revocation_reason then
    raise exception 'revocation_reason is write-once' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger sso_domain_write_once
  before update or delete on public.organisation_sso_domains
  for each row execute function public.sso_domain_write_once();
```

#### SSO settings row (uses existing platform_settings)

```sql
insert into public.platform_settings (key, value, description) values
  ('sso.enabled', 'false'::jsonb,
   'Server-side SSO kill switch. When false, sso_auto_join is a no-op and the callback skips SSO org membership.')
on conflict (key) do nothing;
```

#### sso_auto_join (no provider argument — reads identity itself)

```sql
create or replace function public.sso_auto_join(p_user uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_email text;
  v_domain text;
  v_provider text;
  v_sso_domain public.organisation_sso_domains%rowtype;
begin
  -- Server-side kill switch
  if not public.setting_bool('sso.enabled', false) then return; end if;

  -- Read the user's SSO identity (provider starts with 'sso:')
  select split_part(provider, ':', 2) into v_provider
    from auth.identities
    where user_id = p_user and provider like 'sso:%'
    limit 1;
  if v_provider is null then return; end if;

  select email into v_email from auth.users where id = p_user;
  if v_email is null then return; end if;
  v_domain := lower(split_part(v_email, '@', 2));

  select * into v_sso_domain from public.organisation_sso_domains
    where domain = v_domain
      and sso_provider_id = v_provider
      and verified
      and revoked_at is null
    limit 1;
  if v_sso_domain.id is null then return; end if;

  -- Already a member
  if exists (select 1 from public.organisation_members
             where organisation_id = v_sso_domain.organisation_id
               and user_id = p_user) then return; end if;

  -- Removed members must not be re-added automatically
  if exists (select 1 from public.audit_logs
             where subject_user_id = p_user
               and action = 'organisation.member_removed'
               and (details->>'organisation_id')::uuid = v_sso_domain.organisation_id)
  then return; end if;

  insert into public.organisation_members (organisation_id, user_id, role)
    values (v_sso_domain.organisation_id, p_user, v_sso_domain.default_role);
  insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
    values (p_user, p_user, 'organisation.sso_auto_joined', jsonb_build_object(
      'organisation_id', v_sso_domain.organisation_id,
      'domain', v_domain,
      'sso_provider_id', v_provider,
      'role', v_sso_domain.default_role));
end;
$$;
```

#### Domain management functions

```sql
-- Add a domain (unverified, platform-admin only)
create or replace function public.add_sso_domain(
  p_actor uuid, p_org uuid, p_domain text,
  p_sso_provider_id text, p_default_role text default 'viewer'
) returns uuid ...;

-- Verify a domain (records method, evidence, self-verification flag)
create or replace function public.verify_sso_domain(
  p_actor uuid, p_domain_id uuid, p_method text, p_evidence text
) returns void ...;

-- Revoke a domain (soft-delete with reason, rule 6)
create or replace function public.revoke_sso_domain(
  p_actor uuid, p_domain_id uuid, p_reason text
) returns void ...;
```

Each function: platform-admin only, audit-logged. `verify_sso_domain` sets
`self_verified = true` when verifier == creator (rule 9). `revoke_sso_domain`
sets `revoked_at`/`revoked_by`/`revocation_reason` — no hard delete.

#### Grants

```sql
revoke all on function public.sso_auto_join(uuid) from public, anon, authenticated;
revoke all on function public.add_sso_domain(uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.verify_sso_domain(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.revoke_sso_domain(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sso_auto_join(uuid) to service_role;
grant execute on function public.add_sso_domain(uuid,uuid,text,text,text) to service_role;
grant execute on function public.verify_sso_domain(uuid,uuid,text,text) to service_role;
grant execute on function public.revoke_sso_domain(uuid,uuid,text) to service_role;

revoke all on public.organisation_sso_domains from public, anon, authenticated;
grant select on public.organisation_sso_domains to authenticated;
```

**RLS on `organisation_sso_domains`:** SELECT for authenticated (org members
see their own; platform admins see all). No write policies — service_role
functions only.

### 3. Auth callback hardening

Modify `/auth/callback/route.ts`:

1. After session exchange, detect SSO sessions: check if the user has an
   identity with provider starting with `sso:`.
2. If SSO and `setting_bool('sso.enabled', false)` is true: call
   `sso_auto_join(user_id)` server-side via service_role client.
3. Password and magic-link sessions skip the call entirely.
4. Called from the callback route (decided: simpler, portable, testable).

### 4. Admin domain management UI

Extend `app/admin/organisations/page.tsx`: list, add, verify, revoke
domains. All writes through service_role server actions.

### 5. Kill switches

| Layer | Switch | Default | Controls |
| --- | --- | --- | --- |
| Client | `NEXT_PUBLIC_SFI_ENTERPRISE_SSO_ENABLED` env var | `false` | SSO button visibility |
| Server | `platform_settings` row `sso.enabled` | `false` | `sso_auto_join` and callback SSO processing |

Both must be true for the full flow. Server switch flipped without deploy
(rule 9).

## Attack tests (21)

### Database-level (PGlite) — `sso-attacks.test.ts`

1. Unverified domain → no auto-join
2. Password user at same domain → no auto-join
3. Magic-link user at same domain → no auto-join
4. No domain claim → no membership + RLS denial on direct insert
5. Role escalation: default_role=viewer stays viewer; CHECK rejects owner/admin
6. Already-a-member → no downgrade
7. Removed member → not re-added
8. Duplicate domain → unique violation
9. Public email domains → CHECK violation
10. Invalid domain formats → CHECK violation
11. Server switch off → sso_auto_join no-op
12. Client bypass (signInWithSSO direct) + server switch off → no org membership
13. Revoked domain → no auto-join
14. Self-verification recorded (rule 9)
15. No hard deletes (rule 6) + write-once trigger blocks field changes
16. SSO provider mismatch → no auto-join
17. Write-once: verification fields cannot be changed once set
18. Write-once: revocation fields cannot be changed once set

### Application-level (sfi-dev) — `sso-integration.test.ts`

19. Client switch off → SSO button hidden
20. Open-redirect on callback
21. Unverified domain in SSO response → sign-in but no membership

## Rule 12 checks

1. Full vitest suite
2. TypeScript typecheck
3. Python collector tests
4. `/security-review` at this stage
5. `ecc:security-bounty-hunter`
6. `/code-review high`

## Decided

- Call `sso_auto_join` from `/auth/callback` route (not Auth hook).
- Test IdP: MockSAML on sfi-dev.
- SSO switch in `platform_settings` (not a new table).
- `sso_auto_join(p_user)` takes no provider arg — reads identity itself.
- Write-once trigger on verification and revocation fields.
- sfi-dev confirmed on Supabase Pro.

## Post-security-review fixes (applied before bounty-hunter and code-review)

1. **Removed-member audit bypass:** AFTER DELETE trigger on `organisation_members`
   writes `organisation.member_removed` audit row for direct RLS deletions, so
   `sso_auto_join` does not re-add removed members.
2. **Rule 6 immutable columns:** `sso_domain_write_once` trigger now blocks changes
   to `organisation_id`, `domain`, `sso_provider_id`, `default_role`, `created_by`,
   `created_at`; `verified` may only transition false→true with all verification
   fields set; `self_verified` may only change during that transition.
3. **CHECK constraints:** `verified` implies all verification fields are set;
   `revoked_at` implies `revoked_by` and non-blank `revocation_reason`. Functions
   `verify_sso_domain` and `revoke_sso_domain` reject null/blank inputs.
4. **Rule 9 two-person review:** `verify_sso_domain` raises 42501 when
   `p_actor = created_by` and `review.require_two_person` is true.
5. **MockSAML guard:** documented in `.env.example` and added as a Phase 6
   launch-gate checklist item.
