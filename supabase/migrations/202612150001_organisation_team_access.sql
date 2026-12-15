-- Phase 10.2b first slice: trusted organization provisioning and team membership.
-- Membership writes are intentionally restricted to the server-side service role;
-- the acting platform administrator is passed from the verified server session.

create or replace function public.create_organisation_with_owner(
  p_actor uuid,
  p_name text,
  p_first_owner uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  organisation_id uuid;
  organisation_name text := btrim(coalesce(p_name, ''));
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'Actor is not a platform administrator' using errcode = '42501';
  end if;
  if char_length(organisation_name) not between 1 and 160 then
    raise exception 'Organisation name must be between 1 and 160 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_first_owner) then
    raise exception 'Initial owner does not exist' using errcode = '23503';
  end if;

  insert into public.organisations (name, created_by)
  values (organisation_name, p_actor)
  returning id into organisation_id;

  insert into public.organisation_members (organisation_id, user_id, role)
  values (organisation_id, p_first_owner, 'owner');

  insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
  values (p_actor, p_first_owner, 'organisation.created', jsonb_build_object(
    'organisation_id', organisation_id,
    'organisation_name', organisation_name,
    'initial_role', 'owner'
  ));

  return organisation_id;
end;
$$;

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

  -- Serialize role/removal operations for this tenant so two simultaneous owner
  -- removals cannot leave an organization without an owner.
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
  delete from public.organisation_members
  where organisation_id = p_organisation and user_id = p_target_user;
  insert into public.audit_logs (actor_user_id, subject_user_id, action, details)
  values (p_actor, p_target_user, 'organisation.member_removed', jsonb_build_object(
    'organisation_id', p_organisation, 'previous_role', v_current_role
  ));
end;
$$;

revoke all on function public.create_organisation_with_owner(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.manage_organisation_member(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_organisation_with_owner(uuid, text, uuid) to service_role;
grant execute on function public.manage_organisation_member(uuid, uuid, uuid, text, text) to service_role;
