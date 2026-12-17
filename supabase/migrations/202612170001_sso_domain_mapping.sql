-- Stage 10.2a — SSO-to-organisation domain mapping.
--
-- Maps verified corporate email domains to organisations so that SSO
-- users are automatically added as members on first login. Rule 6:
-- no in-place edits or deletes; verification and revocation fields
-- are write-once (null->value only). Rule 9: self-verification is
-- allowed but recorded.

-- ---------------------------------------------------------------------------
-- 1. SSO server-side kill switch (uses existing platform_settings)
-- ---------------------------------------------------------------------------

insert into public.platform_settings (key, value, description) values
  ('sso.enabled', 'false'::jsonb,
   'Server-side SSO kill switch. When false, sso_auto_join is a no-op and the callback skips SSO org membership.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Public email domain blocker
-- ---------------------------------------------------------------------------

create or replace function public.is_public_email_domain(d text)
returns boolean language sql immutable as $$
  select d = any(array[
    'gmail.com','googlemail.com','outlook.com','hotmail.com','live.com',
    'yahoo.com','icloud.com','proton.me','protonmail.com','aol.com',
    'mail.com','zoho.com','yandex.com','tutanota.com','fastmail.com'
  ]);
$$;

-- ---------------------------------------------------------------------------
-- 3. Domain table (rule 6: no in-place edits or deletes)
-- ---------------------------------------------------------------------------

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
  -- Verification (write-once: null->value only, trigger-enforced)
  verified boolean not null default false,
  verified_by uuid references auth.users (id),
  verified_at timestamptz,
  verification_method text check (verification_method is null
    or verification_method in ('dns_txt', 'admin_attestation', 'document_review')),
  verification_evidence text,
  self_verified boolean not null default false,
  -- Revocation (write-once: null->value only, trigger-enforced)
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id),
  revocation_reason text,
  -- Provenance
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (domain),
  -- Fix 3: verified implies all verification fields are set
  check (not verified or (
    verified_at is not null
    and verified_by is not null
    and verification_method is not null
    and verification_evidence is not null
    and char_length(verification_evidence) > 0
  )),
  -- Fix 3: revoked_at implies revoked_by and non-blank reason
  check (revoked_at is null or (
    revoked_by is not null
    and revocation_reason is not null
    and char_length(revocation_reason) > 0
  ))
);

-- ---------------------------------------------------------------------------
-- 4. Write-once trigger (rule 6)
-- ---------------------------------------------------------------------------

create or replace function public.sso_domain_write_once()
returns trigger language plpgsql as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'organisation_sso_domains rows cannot be deleted (rule 6)'
      using errcode = '42501';
  end if;

  -- Immutable columns: organisation_id, domain, sso_provider_id, default_role, created_by, created_at
  if new.organisation_id is distinct from old.organisation_id then
    raise exception 'organisation_id is immutable' using errcode = '23514';
  end if;
  if new.domain is distinct from old.domain then
    raise exception 'domain is immutable' using errcode = '23514';
  end if;
  if new.sso_provider_id is distinct from old.sso_provider_id then
    raise exception 'sso_provider_id is immutable' using errcode = '23514';
  end if;
  if new.default_role is distinct from old.default_role then
    raise exception 'default_role is immutable' using errcode = '23514';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'created_by is immutable' using errcode = '23514';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'created_at is immutable' using errcode = '23514';
  end if;

  -- verified may only transition false -> true (never true -> false)
  if old.verified and not new.verified then
    raise exception 'verified cannot be reverted to false' using errcode = '23514';
  end if;
  -- When verified transitions false -> true, all verification fields must be set in the same update
  if not old.verified and new.verified then
    if new.verified_at is null or new.verified_by is null
       or new.verification_method is null or new.verification_evidence is null then
      raise exception 'verified transition requires verified_at, verified_by, verification_method and verification_evidence'
        using errcode = '23514';
    end if;
  end if;
  -- self_verified may only change during the false->true verified transition
  if new.self_verified is distinct from old.self_verified and not (not old.verified and new.verified) then
    raise exception 'self_verified may only change during verification' using errcode = '23514';
  end if;

  -- Verification fields: once set, cannot change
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
  -- Revocation fields: once set, cannot change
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

-- ---------------------------------------------------------------------------
-- 5. sso_auto_join — reads identity itself, no provider argument
-- ---------------------------------------------------------------------------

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

  -- Already a member — no downgrade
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

-- ---------------------------------------------------------------------------
-- 6. Domain management functions (platform-admin only, audit-logged)
-- ---------------------------------------------------------------------------

create or replace function public.add_sso_domain(
  p_actor uuid,
  p_org uuid,
  p_domain text,
  p_sso_provider_id text,
  p_default_role text default 'viewer'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'Actor is not a platform administrator' using errcode = '42501';
  end if;

  insert into public.organisation_sso_domains
    (organisation_id, sso_provider_id, domain, default_role, created_by)
  values
    (p_org, p_sso_provider_id, p_domain, p_default_role, p_actor)
  returning id into v_id;

  insert into public.audit_logs (actor_user_id, action, details)
  values (p_actor, 'sso.domain_added', jsonb_build_object(
    'domain_id', v_id,
    'organisation_id', p_org,
    'domain', p_domain,
    'sso_provider_id', p_sso_provider_id,
    'default_role', p_default_role));
  return v_id;
end;
$$;

create or replace function public.verify_sso_domain(
  p_actor uuid,
  p_domain_id uuid,
  p_method text,
  p_evidence text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_created_by uuid;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'Actor is not a platform administrator' using errcode = '42501';
  end if;

  if p_method is null or char_length(trim(p_method)) = 0 then
    raise exception 'Verification method is required' using errcode = '22023';
  end if;
  if p_evidence is null or char_length(trim(p_evidence)) = 0 then
    raise exception 'Verification evidence is required' using errcode = '22023';
  end if;

  select created_by into v_created_by
    from public.organisation_sso_domains where id = p_domain_id;
  if v_created_by is null then
    raise exception 'Domain not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.organisation_sso_domains where id = p_domain_id and verified) then
    raise exception 'Domain is already verified' using errcode = '23514';
  end if;
  if exists (select 1 from public.organisation_sso_domains where id = p_domain_id and revoked_at is not null) then
    raise exception 'Domain has been revoked and cannot be verified' using errcode = '23514';
  end if;

  -- Rule 9 / two-person review: when the switch is on, the person who
  -- registered the domain may not also verify it.
  if p_actor = v_created_by and public.setting_bool('review.require_two_person', false) then
    raise exception 'Two-person review is required: the person who registered this domain may not verify it'
      using errcode = '42501';
  end if;

  update public.organisation_sso_domains
    set verified = true,
        verified_by = p_actor,
        verified_at = now(),
        verification_method = p_method,
        verification_evidence = p_evidence,
        self_verified = (p_actor = v_created_by)
    where id = p_domain_id;

  insert into public.audit_logs (actor_user_id, action, details)
  values (p_actor, 'sso.domain_verified', jsonb_build_object(
    'domain_id', p_domain_id,
    'method', p_method,
    'self_verified', (p_actor = v_created_by)));
end;
$$;

create or replace function public.revoke_sso_domain(
  p_actor uuid,
  p_domain_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'Actor is not a platform administrator' using errcode = '42501';
  end if;

  if p_reason is null or char_length(trim(p_reason)) = 0 then
    raise exception 'Revocation reason is required' using errcode = '22023';
  end if;

  if not exists (select 1 from public.organisation_sso_domains where id = p_domain_id) then
    raise exception 'Domain not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.organisation_sso_domains where id = p_domain_id and revoked_at is not null) then
    raise exception 'Domain is already revoked' using errcode = '23514';
  end if;

  update public.organisation_sso_domains
    set revoked_at = now(),
        revoked_by = p_actor,
        revocation_reason = p_reason
    where id = p_domain_id;

  insert into public.audit_logs (actor_user_id, action, details)
  values (p_actor, 'sso.domain_revoked', jsonb_build_object(
    'domain_id', p_domain_id,
    'reason', p_reason));
end;
$$;

-- ---------------------------------------------------------------------------
-- 7a. Patch manage_organisation_member to flag its own DELETE so the
-- audit trigger (7b) skips when the function handles the audit row itself.
-- ---------------------------------------------------------------------------

create or replace function public.manage_organisation_member(
  p_actor uuid,
  p_organisation uuid,
  p_target_user uuid,
  p_operation text,
  p_role text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_current_role text;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'Actor is not a platform administrator' using errcode = '42501';
  end if;

  perform 1 from public.organisations where id = p_organisation for update;
  if not found then
    raise exception 'Organisation does not exist' using errcode = '23503';
  end if;

  if p_operation is null or p_operation not in ('add', 'set_role', 'remove') then
    raise exception 'Unknown organisation membership operation' using errcode = '22023';
  end if;

  if p_operation in ('add', 'set_role') then
    if p_role is null or p_role not in ('owner', 'admin', 'analyst', 'viewer') then
      raise exception 'Unknown organisation role' using errcode = '22023';
    end if;
    if not exists (select 1 from auth.users where id = p_target_user) then
      raise exception 'Member account does not exist' using errcode = '23503';
    end if;
  end if;

  if p_operation = 'add' then
    insert into public.organisation_members (organisation_id, user_id, role)
    values (p_organisation, p_target_user, p_role);
    insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
    values (p_actor, p_target_user, 'organisation.member_added', jsonb_build_object(
      'organisation_id', p_organisation, 'role', p_role
    ));
    return;
  end if;

  select m.role into v_current_role
  from public.organisation_members
  as m
  where organisation_id = p_organisation and user_id = p_target_user
  for update;
  if not found then
    raise exception 'Member is not on this organisation roster' using errcode = '23503';
  end if;

  if p_operation = 'set_role' then
    if v_current_role = p_role then
      return;
    end if;
    if v_current_role = 'owner' and p_role <> 'owner' and
       (select count(*) from public.organisation_members
         where organisation_id = p_organisation and role = 'owner') <= 1 then
      raise exception 'An organisation must keep at least one owner' using errcode = '23514';
    end if;
    update public.organisation_members
    set role = p_role
    where organisation_id = p_organisation and user_id = p_target_user;
    insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
    values (p_actor, p_target_user, 'organisation.member_role_changed', jsonb_build_object(
      'organisation_id', p_organisation, 'previous_role', v_current_role, 'role', p_role
    ));
    return;
  end if;

  if v_current_role = 'owner' and
     (select count(*) from public.organisation_members
       where organisation_id = p_organisation and role = 'owner') <= 1 then
    raise exception 'An organisation must keep at least one owner' using errcode = '23514';
  end if;
  -- Flag so audit_member_removal trigger skips — this function writes its own row.
  perform set_config('sfi.skip_member_removal_audit', 'true', true);
  delete from public.organisation_members
  where organisation_id = p_organisation and user_id = p_target_user;
  perform set_config('sfi.skip_member_removal_audit', '', true);
  insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
  values (p_actor, p_target_user, 'organisation.member_removed', jsonb_build_object(
    'organisation_id', p_organisation, 'previous_role', v_current_role
  ));
end;
$$;

-- ---------------------------------------------------------------------------
-- 7b. Audit trigger for direct RLS membership removals (fix 1)
-- ---------------------------------------------------------------------------
-- organisation_members has a DELETE RLS policy for org admins. A direct DELETE
-- through RLS skips manage_organisation_member and its audit row, so
-- sso_auto_join would re-add the user. This trigger writes the audit row that
-- the function would have written, closing the bypass.

create or replace function public.audit_member_removal()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  -- manage_organisation_member sets this flag before its DELETE so we skip here.
  if current_setting('sfi.skip_member_removal_audit', true) = 'true' then
    return null;
  end if;
  insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
  values (
    coalesce(nullif(current_setting('request.jwt.claim.sub', true), '')::uuid, old.user_id),
    old.user_id,
    'organisation.member_removed',
    jsonb_build_object('organisation_id', old.organisation_id, 'previous_role', old.role, 'source', 'direct_rls')
  );
  return null;
end;
$$;

create trigger audit_member_removal_trigger
  after delete on public.organisation_members
  for each row execute function public.audit_member_removal();

-- ---------------------------------------------------------------------------
-- 8. Grants (renumbered from 7)
-- ---------------------------------------------------------------------------

revoke all on function public.is_public_email_domain(text) from public, anon;
grant execute on function public.is_public_email_domain(text) to authenticated, service_role;

revoke all on function public.sso_auto_join(uuid) from public, anon, authenticated;
grant execute on function public.sso_auto_join(uuid) to service_role;

revoke all on function public.add_sso_domain(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.add_sso_domain(uuid,uuid,text,text,text) to service_role;

revoke all on function public.verify_sso_domain(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.verify_sso_domain(uuid,uuid,text,text) to service_role;

revoke all on function public.revoke_sso_domain(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.revoke_sso_domain(uuid,uuid,text) to service_role;

-- ---------------------------------------------------------------------------
-- 9. RLS on organisation_sso_domains
-- ---------------------------------------------------------------------------

alter table public.organisation_sso_domains enable row level security;
revoke all on public.organisation_sso_domains from public, anon, authenticated;
grant select on public.organisation_sso_domains to authenticated;

drop policy if exists "Org members see own domains" on public.organisation_sso_domains;
create policy "Org members see own domains" on public.organisation_sso_domains
for select to authenticated using (
  public.is_platform_admin()
  or exists (
    select 1 from public.organisation_members
    where organisation_members.organisation_id = organisation_sso_domains.organisation_id
      and organisation_members.user_id = auth.uid()
  )
);
