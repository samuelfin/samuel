-- Samuel Vault: an approved sector tag can be withdrawn (rule 6).
--
-- review_sector_tag only accepted pending tags, so a tag approved by mistake
-- could never be corrected. A pending tag is approved or rejected; an approved
-- tag may be withdrawn with a reason. The original approval is kept in
-- audit_logs before the row records the withdrawal, so no decision is lost.

create or replace function public.review_sector_tag(
  p_tag_id uuid,
  p_actor uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  tag record;
  is_self boolean;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
    and not exists (select 1 from public.platform_staff where user_id = p_actor and role in ('analyst', 'editor')) then
    raise exception 'Staff review required' using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected', 'withdrawn') then
    raise exception 'Decision must be approved, rejected, or withdrawn' using errcode = '23514';
  end if;

  select * into tag from public.document_sector_tags where id = p_tag_id for update;
  if tag.id is null then
    raise exception 'No such tag: %', p_tag_id using errcode = '23503';
  end if;

  -- pending -> approved | rejected | withdrawn; approved -> withdrawn.
  -- Rejected and withdrawn are terminal.
  if not (tag.review_status = 'pending'
          or (tag.review_status = 'approved' and p_decision = 'withdrawn')) then
    raise exception 'That tag has already been %', tag.review_status using errcode = '23514';
  end if;

  if p_decision = 'withdrawn' and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Withdrawal requires a non-blank reason (rule 6)' using errcode = '23514';
  end if;

  is_self := tag.tagged_by is not null and tag.tagged_by = p_actor;

  if is_self and p_decision <> 'withdrawn' and public.setting_bool('review.require_two_person', false) then
    raise exception 'Two-person review is required: the tagger may not review their own tag'
      using errcode = '42501';
  end if;

  if tag.review_status = 'approved' then
    insert into public.audit_logs (actor_user_id, action, details)
    values (p_actor, 'vault.sector_tag.withdrawn', jsonb_build_object(
      'tag_id', tag.id,
      'document_id', tag.document_id,
      'sector_id', tag.sector_id,
      'sub_sector_id', tag.sub_sector_id,
      'approved_by', tag.reviewed_by,
      'approved_at', tag.reviewed_at,
      'self_reviewed', tag.self_reviewed,
      'reason', left(btrim(p_reason), 500)
    ));
  end if;

  perform set_config('sfi.sector_tag_review', '1', true);
  update public.document_sector_tags
     set review_status = p_decision,
         reviewed_by = p_actor,
         reviewed_at = now(),
         self_reviewed = case when p_decision = 'withdrawn' then tag.self_reviewed else is_self end,
         withdrawal_reason = case when p_decision = 'withdrawn' then left(btrim(p_reason), 500) else null end
   where id = p_tag_id;
end;
$$;

revoke all on function public.review_sector_tag(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_sector_tag(uuid, uuid, text, text) to service_role;
