-- Match the text return type even when no offers are eligible.
create or replace function public.api_read_public_offers(p_key_id uuid,p_after timestamptz default null,p_after_id uuid default null,p_limit integer default 50)
returns table(id uuid,company_name text,offer_type text,security_type text,offer_name text,price_low numeric,price_high numeric,price_fixed numeric,price_currency text,units_offered bigint,document_title text,source_uri text,source_page integer,retrieved_at timestamptz,licence_id uuid,cursor_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.api_key_has_scope(p_key_id,'offers.read') then raise exception 'API scope denied' using errcode='42501'; end if;
  if p_limit not between 1 and 100 then raise exception 'Invalid page size' using errcode='22023'; end if;
  return query
  select o.id,c.name,o.offer_type,o.security_type,o.offer_name,o.price_low,o.price_high,o.price_fixed,
         o.price_currency::text,o.units_offered,d.title,d.source_uri,o.source_page,sr.retrieved_at,lic.id,o.created_at
    from public.public_offers o join public.companies c on c.id=o.company_id and c.review_status='approved'
    join public.documents d on d.id=o.document_id and d.review_status='approved' and d.licence_class <> 'unverified'
    join public.source_records sr on sr.id=o.source_record_id and sr.document_id=d.id
    join public.datasets ds on ds.id=sr.dataset_id and ds.is_active
    join public.data_licences lic on lic.id=ds.licence_id and lic.provider_id=ds.provider_id and lic.status='active'
      and lic.allows_redistribution and (lic.valid_from is null or lic.valid_from<=current_date)
      and (lic.valid_to is null or lic.valid_to>=current_date)
   where o.review_status='approved' and public.public_offer_is_published(o.id)
     and public.is_redistributable_source(o.source_record_id)
     and (p_after is null or (o.created_at,o.id)>(p_after,p_after_id))
   order by o.created_at,o.id limit p_limit+1;
end;
$$;
revoke all on function public.api_read_public_offers(uuid,timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.api_read_public_offers(uuid,timestamptz,uuid,integer) to service_role;
