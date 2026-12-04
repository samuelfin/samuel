-- Samuel Terminal -- the rename guard was reading a column announcements does not have.
--
-- guard_company_rename_sources (202611270001) checks that a cited announcement
-- exists and is published. It read `review_status`; announcements call that
-- column `status`. plpgsql resolves columns at execution, so the function was
-- created without complaint and raised 42703 the first time a rename cited an
-- announcement: the citation was neither accepted nor properly refused.
--
-- This is a new migration, and 202611270001 is deliberately left as it was.
-- That file may already have run against a deployed database, where editing it
-- would change nothing while the file looked fixed. create or replace here is
-- what reaches a database that has already applied it.
--
-- The body is otherwise unchanged: the one difference is `review_status` to
-- `status` in the announcements lookup. The document branch, messages,
-- SQLSTATEs and search_path are as they were. The sibling succession guard
-- had the same defect and was corrected earlier by 202611230002.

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
    if doc_status is null then
      raise exception 'No such document: %', new.document_id using errcode = '23503';
    end if;
    if doc_status <> 'approved' then
      raise exception 'A rename must cite an approved document' using errcode = '23514';
    end if;
    if doc_licence = 'unverified' then
      raise exception 'A rename cannot cite a document whose licence is unverified' using errcode = '23514';
    end if;
  end if;

  if new.announcement_id is not null then
    select status into ann_status from public.announcements where id = new.announcement_id;
    if ann_status is null then
      raise exception 'No such announcement: %', new.announcement_id using errcode = '23503';
    end if;
    if ann_status <> 'published' then
      raise exception 'A rename must cite a published announcement' using errcode = '23514';
    end if;
  end if;

  -- A company cannot have been formerly itself. The address it lives at now is
  -- not a former address, and a redirect from it would be a loop.
  select slug into company_slug from public.companies where id = new.company_id;
  if company_slug is null then
    raise exception 'No such company: %', new.company_id using errcode = '23503';
  end if;
  if company_slug = new.former_slug then
    raise exception 'That is the address the company lives at now, not a former one'
      using errcode = '23514';
  end if;

  return new;
end;
$$;
