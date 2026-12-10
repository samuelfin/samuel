-- A seed may record the pilot's cited bulletin before the documents desk has
-- uploaded and reviewed it. Such a row remains pending and cannot be published.
alter table public.company_renames
  add column if not exists source_reference text;

alter table public.company_renames
  drop constraint if exists company_renames_source_check;

alter table public.company_renames
  add constraint company_renames_source_check check (
    document_id is not null or announcement_id is not null or
    (review_status = 'pending' and source_reference is not null and char_length(btrim(source_reference)) between 8 and 1000)
  );

create or replace function public.guard_company_rename_sources()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  doc_status text;
  doc_licence text;
  ann_status text;
  company_slug text;
begin
  if new.document_id is not null then
    select review_status, licence_class into doc_status, doc_licence
      from public.documents where id = new.document_id;
    if doc_status is null then raise exception 'No such document: %', new.document_id using errcode = '23503'; end if;
    if doc_status <> 'approved' then raise exception 'A rename must cite an approved document' using errcode = '23514'; end if;
    if doc_licence = 'unverified' then raise exception 'A rename cannot cite a document whose licence is unverified' using errcode = '23514'; end if;
  end if;
  if new.announcement_id is not null then
    select status into ann_status from public.announcements where id = new.announcement_id;
    if ann_status is null then raise exception 'No such announcement: %', new.announcement_id using errcode = '23503'; end if;
    if ann_status <> 'published' then raise exception 'A rename must cite a published announcement' using errcode = '23514'; end if;
  end if;
  if new.review_status = 'approved' and new.document_id is null and new.announcement_id is null then
    raise exception 'A rename needs its reviewed notice before approval' using errcode = '23514';
  end if;
  select slug into company_slug from public.companies where id = new.company_id;
  if company_slug is null then raise exception 'No such company: %', new.company_id using errcode = '23503'; end if;
  if company_slug = new.former_slug then raise exception 'That is the address the company lives at now, not a former one' using errcode = '23514'; end if;
  return new;
end;
$$;

drop trigger if exists company_renames_source_guard on public.company_renames;
create trigger company_renames_source_guard before insert or update on public.company_renames
for each row execute function public.guard_company_rename_sources();
