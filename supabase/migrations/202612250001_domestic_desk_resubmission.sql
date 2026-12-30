-- A rejected proposal must not block the same figure from being submitted again.
-- Rejections stay on record, so duplicates are checked against the decisions.
alter table public.domestic_candidates
  drop constraint domestic_candidates_source_id_series_id_period_start_period_key;
create index domestic_candidates_source_idx on public.domestic_candidates(source_id,series_id);

create function public.guard_domestic_duplicate() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  -- Two identical submissions at once must not both pass the check.
  perform pg_advisory_xact_lock(hashtext('domestic_candidates'),hashtext(new.source_id::text||new.series_id));
  if exists(select from public.domestic_candidates c
      left join public.domestic_decisions d on d.candidate_id=c.id
      where c.source_id=new.source_id and c.series_id=new.series_id
        and c.period_start=new.period_start and c.period_end=new.period_end
        and c.reported=new.reported and c.page_number=new.page_number and c.released=new.released
        and d.decision is distinct from 'reject') then
    raise exception 'This figure is already waiting or approved' using errcode='23505';
  end if;
  return new;
end $$;
revoke all on function public.guard_domestic_duplicate() from public,anon,authenticated;
create trigger domestic_candidates_duplicate before insert on public.domestic_candidates
  for each row execute function public.guard_domestic_duplicate();

-- Approval files evidence against the same document. Only the received original,
-- whose checksum is the document's own, can support another figure.
create view public.domestic_originals as
select r.id, r.document_id, r.source_uri, r.retrieved_at, d.title, d.provider_id
from public.source_records r
join public.documents d on d.id=r.document_id
where r.dataset_id in ('cbn.publications','nbs.publications','nuprc.publications')
  and d.review_status='approved' and r.content_sha256=d.sha256 and r.source_uri=d.source_uri;
revoke all on public.domestic_originals from public,anon,authenticated;
grant select on public.domestic_originals to service_role;
