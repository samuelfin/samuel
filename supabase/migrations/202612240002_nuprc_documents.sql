insert into public.datasets(id,provider_id,description,frequency)
values('nuprc.publications','nuprc','NUPRC production releases. Inactive until rights review.','per_event')
on conflict do nothing;
insert into public.platform_settings(key,value,description)
values('collector.nuprc.rights_approved','false','NUPRC document collection rights confirmed')
on conflict do nothing;

create or replace function public.collector_source_allowed(p_provider_id text,p_dataset_id text)
returns boolean language sql immutable set search_path=pg_catalog,public as $$
  select coalesce((p_provider_id,p_dataset_id) in (
    ('cbn','cbn.publications'),('nbs','nbs.publications'),
    ('issuer_ir','issuer_ir.documents'),('issuer_ir','companies.documents'),
    ('issuer_ir','companies.financials'),('ngx','ngx.documents'),
    ('opec','opec.publications'),('eia','eia.publications'),('nuprc','nuprc.publications')
  ),false)
$$;

alter table public.source_records add constraint nuprc_release_host
check (dataset_id <> 'nuprc.publications' or
  (source_uri is not null and source_uri ~ '^https://([a-z0-9-]+\.)*nuprc\.gov\.ng(/|$)'));
