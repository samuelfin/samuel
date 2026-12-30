-- Staff-only preview. Recheck the reviewed snapshot within the release transaction.
create view public.draft_release_queue as
select i.id, i.title, i.updated_at,
  md5(to_jsonb(i)::text || coalesce(c.refs::text,'')) as revision,
  case when i.ai_assisted then 'Review AI assistance individually'
       when i.supersedes_id is not null then 'Review correction individually'
       when i.kind not in ('article','analysis') then 'Review individually'
       when c.refs is null then 'Missing citation'
       when not c.ok then 'Check document approval, announcement status and display rights'
  end as blocker
from public.editorial_items i
cross join lateral (
  select jsonb_agg(to_jsonb(e) order by e.id) refs,
    bool_and(coalesce(d.review_status='approved' and d.licence_class <> 'unverified'
      and (e.announcement_id is null or a.status='published')
      and exists (select 1 from public.source_records r
        where r.document_id=d.id and (e.announcement_id is null or r.id=a.source_record_id)
          and public.is_displayable_source(r.id)),false)) ok
  from public.editorial_citations e
  left join public.announcements a on a.id=e.announcement_id
  left join public.documents d on d.id=coalesce(e.document_id,a.document_id)
  where e.item_id=i.id
) c
where i.status='draft';
revoke all on public.draft_release_queue from public, anon, authenticated;
grant select on public.draft_release_queue to service_role;

create function public.release_reviewed_drafts(actor uuid, revisions jsonb)
returns integer language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare entry record; total integer := 0;
begin
  if revisions is null or jsonb_typeof(revisions)<>'object' or revisions='{}'::jsonb
     or (select count(*) from jsonb_each(revisions)) > 50 then
    raise exception 'Invalid batch';
  end if;
  -- Keep citation inserts/deletes from changing the snapshot during release.
  lock table public.editorial_citations in share mode;
  for entry in select * from jsonb_each_text(revisions) order by key loop
    perform 1 from public.editorial_items where id=entry.key::uuid for update;
    if not exists (select 1 from public.draft_release_queue
       where id=entry.key::uuid and revision=entry.value and blocker is null) then
      raise exception 'Review required';
    end if;
    perform public.publish_editorial_item(entry.key::uuid,actor);
    total := total+1;
  end loop;
  return total;
end $$;
revoke all on function public.release_reviewed_drafts(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.release_reviewed_drafts(uuid,jsonb) to service_role;

create view public.statement_release_queue as
with visible as materialized (
  select (v->>'id')::uuid id from public.companies c
  cross join lateral public.public_company_statements(c.id) v
)
select c.id company_id,c.name,c.slug,s.id,s.period_type,s.period_end,s.statement_type,
  case when s.id is null then 'No data yet'
       when v.id is not null then 'Public'
       when s.review_status <> 'approved' then 'Statement • '||s.review_status
       when c.review_status <> 'approved' then 'Company approval required'
       when d.review_status <> 'approved' then 'Document approval required'
       when d.licence_class='unverified' then 'Document rights unverified'
       when not ds.is_active and ds.licence_id is null then 'Dataset inactive • no linked licence'
       when not ds.is_active then 'Dataset inactive'
       when not public.is_displayable_source(r.id) then 'Display permission unavailable'
       else 'Check provenance, lines and review date' end as reason
from public.companies c
left join public.financial_statements s on s.company_id=c.id
left join public.documents d on d.id=s.document_id
left join public.source_records r on r.id=s.source_record_id
left join public.datasets ds on ds.id=r.dataset_id
left join visible v on v.id=s.id;
revoke all on public.statement_release_queue from public,anon,authenticated;
grant select on public.statement_release_queue to service_role;

-- Expose only the association to approved companies and public story metadata.
create view public.company_publications with (security_barrier=true) as
select c.id company_id,i.id,i.title,i.kind,i.status,i.published_at,
       '/research/'||i.slug href,i.ai_assisted,i.correction_reason,i.withdrawal_reason
from public.editorial_items i join public.companies c on c.id=i.company_id
where c.review_status='approved' and i.status in ('published','withdrawn')
  and (i.status='withdrawn' or not exists (
    select 1 from public.editorial_citations e
    left join public.announcements a on a.id=e.announcement_id
    left join public.documents d on d.id=coalesce(e.document_id,a.document_id)
    where e.item_id=i.id and not coalesce(
      d.review_status='approved' and d.licence_class <> 'unverified'
      and (e.announcement_id is null or a.status='published')
      and exists (select 1 from public.source_records r
        where r.document_id=d.id and (e.announcement_id is null or r.id=a.source_record_id)
        and public.is_displayable_source(r.id)),false)))
union all
select c.id,a.id,a.headline,'announcement',a.status,a.announced_at,
       case when a.status='published' and a.source_uri ~ '^https?://' then a.source_uri end,
       false,a.correction_reason,a.withdrawal_reason
from public.announcements a join public.companies c on c.id=a.company_id
join public.documents d on d.id=a.document_id
where c.review_status='approved' and (a.status='withdrawn' or
  (a.status='published' and d.review_status='approved' and d.licence_class <> 'unverified'
    and public.is_displayable_source(a.source_record_id)));
revoke all on public.company_publications from public,anon,authenticated;
grant select on public.company_publications to anon,authenticated;
