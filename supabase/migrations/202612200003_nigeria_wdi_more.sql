-- Twelve more annual Nigeria series from World Development Indicators (source 2).
--
-- Same rules as 202612150004: each series has its own dataset, which stays
-- inactive and collects nothing until an operator links its own active licence
-- (collection_licence). The collector stages pending candidates only; a person
-- verifies each period and its release date before anything is published.
-- Values are stored as reported (current US$, naira per US$ and percentages).

insert into public.datasets(id,provider_id,description,frequency) values
 ('world_bank.nga_oil_rents','world_bank','WDI NY.GDP.PETR.RT.ZS, Nigeria','annual'),
 ('world_bank.nga_broad_money','world_bank','WDI FM.LBL.BMNY.GD.ZS, Nigeria','annual'),
 ('world_bank.nga_lending_rate','world_bank','WDI FR.INR.LEND, Nigeria','annual'),
 ('world_bank.nga_real_interest','world_bank','WDI FR.INR.RINR, Nigeria','annual'),
 ('world_bank.nga_deflator','world_bank','WDI NY.GDP.DEFL.KD.ZG, Nigeria','annual'),
 ('world_bank.nga_remittances','world_bank','WDI BX.TRF.PWKR.CD.DT, Nigeria','annual'),
 ('world_bank.nga_fdi','world_bank','WDI BX.KLT.DINV.CD.WD, Nigeria','annual'),
 ('world_bank.nga_reserves','world_bank','WDI FI.RES.TOTL.CD, Nigeria','annual'),
 ('world_bank.nga_fx_rate','world_bank','WDI PA.NUS.FCRF, Nigeria','annual'),
 ('world_bank.nga_agriculture','world_bank','WDI NV.AGR.TOTL.ZS, Nigeria','annual'),
 ('world_bank.nga_manufacturing','world_bank','WDI NV.IND.MANF.ZS, Nigeria','annual'),
 ('world_bank.nga_urban','world_bank','WDI SP.URB.TOTL.IN.ZS, Nigeria','annual')
on conflict (id) do nothing;

insert into public.economic_series(id,dataset_id,provider_id,name,unit,magnitude,frequency,definition) values
 ('wb-nga-oil-rents','world_bank.nga_oil_rents','world_bank','Nigeria oil rents','percent','units','annual','Value of crude oil production at regional prices minus total costs of production, as a percentage of GDP.'),
 ('wb-nga-broad-money','world_bank.nga_broad_money','world_bank','Nigeria broad money','percent','units','annual','Broad money as a percentage of GDP.'),
 ('wb-nga-lending-rate','world_bank.nga_lending_rate','world_bank','Nigeria lending interest rate','percent','units','annual','Rate charged by banks on loans to the private sector, annual average.'),
 ('wb-nga-real-interest','world_bank.nga_real_interest','world_bank','Nigeria real interest rate','percent','units','annual','Lending interest rate adjusted for inflation as measured by the GDP deflator.'),
 ('wb-nga-deflator','world_bank.nga_deflator','world_bank','Nigeria inflation, GDP deflator','percent','units','annual','Annual change in the GDP implicit deflator.'),
 ('wb-nga-remittances','world_bank.nga_remittances','world_bank','Nigeria personal remittances received','USD','units','annual','Personal transfers and compensation of employees received, in current US dollars.'),
 ('wb-nga-fdi','world_bank.nga_fdi','world_bank','Nigeria foreign direct investment, net inflows','USD','units','annual','Net inflows of foreign direct investment (balance of payments), in current US dollars. Can be negative.'),
 ('wb-nga-reserves','world_bank.nga_reserves','world_bank','Nigeria total reserves including gold','USD','units','annual','Monetary gold, special drawing rights, IMF reserve position and foreign exchange, in current US dollars.'),
 ('wb-nga-fx-rate','world_bank.nga_fx_rate','world_bank','Nigeria official exchange rate','NGN_per_USD','units','annual','Official exchange rate in naira per US dollar, annual average.'),
 ('wb-nga-agriculture','world_bank.nga_agriculture','world_bank','Nigeria agriculture, value added','percent','units','annual','Agriculture, forestry and fishing value added as a percentage of GDP.'),
 ('wb-nga-manufacturing','world_bank.nga_manufacturing','world_bank','Nigeria manufacturing, value added','percent','units','annual','Manufacturing value added as a percentage of GDP.'),
 ('wb-nga-urban','world_bank.nga_urban','world_bank','Nigeria urban population','percent','units','annual','Urban population as a percentage of the total population.')
on conflict (id) do nothing;

alter table public.international_candidates drop constraint international_candidates_reported_check;
alter table public.international_candidates add constraint international_candidates_reported_check check (
 reported ~ '^-?[0-9]{1,20}([.][0-9]{1,18})?$'
 and (reported not like '-%' or series_id in ('wb-nga-inflation','wb-nga-growth','wb-nga-real-interest','wb-nga-deflator','wb-nga-fdi'))
 and (series_id not in ('wb-nga-unemployment','wb-nga-urban','wb-nga-agriculture','wb-nga-manufacturing','wb-nga-oil-rents')
      or reported::numeric <= 100)
 and (series_id <> 'wb-nga-population' or reported ~ '^[0-9]+$')
);

create or replace function public.nigeria_wdi_code(series text) returns text
language sql immutable set search_path=pg_catalog as $$
 select case series
   when 'wb-nga-gdp-usd' then 'NY.GDP.MKTP.CD'
   when 'wb-nga-inflation' then 'FP.CPI.TOTL.ZG'
   when 'wb-nga-population' then 'SP.POP.TOTL'
   when 'wb-nga-unemployment' then 'SL.UEM.TOTL.ZS'
   when 'wb-nga-growth' then 'NY.GDP.MKTP.KD.ZG'
   when 'wb-nga-percapita' then 'NY.GDP.PCAP.CD'
   when 'wb-nga-oil-rents' then 'NY.GDP.PETR.RT.ZS'
   when 'wb-nga-broad-money' then 'FM.LBL.BMNY.GD.ZS'
   when 'wb-nga-lending-rate' then 'FR.INR.LEND'
   when 'wb-nga-real-interest' then 'FR.INR.RINR'
   when 'wb-nga-deflator' then 'NY.GDP.DEFL.KD.ZG'
   when 'wb-nga-remittances' then 'BX.TRF.PWKR.CD.DT'
   when 'wb-nga-fdi' then 'BX.KLT.DINV.CD.WD'
   when 'wb-nga-reserves' then 'FI.RES.TOTL.CD'
   when 'wb-nga-fx-rate' then 'PA.NUS.FCRF'
   when 'wb-nga-agriculture' then 'NV.AGR.TOTL.ZS'
   when 'wb-nga-manufacturing' then 'NV.IND.MANF.ZS'
   when 'wb-nga-urban' then 'SP.URB.TOTL.IN.ZS'
 end
$$;
revoke all on function public.nigeria_wdi_code(text) from public,anon,authenticated,sfi_collector,service_role;

create or replace function public.collection_licence(p_series text) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
 select l.id from public.economic_series s
 join public.datasets d on d.id=s.dataset_id and s.provider_id=d.provider_id
 join public.data_licences l on d.licence_id=l.id and l.provider_id=d.provider_id
 where s.id=p_series and (s.id,d.id,d.provider_id) in (
   ('fred-us-fedfunds','fred.us_fedfunds','fred'),
   ('wb-nga-gdp-usd','world_bank.nga_gdp','world_bank'),
   ('wb-nga-inflation','world_bank.nga_inflation','world_bank'),
   ('wb-nga-population','world_bank.nga_population','world_bank'),
   ('wb-nga-unemployment','world_bank.nga_unemployment','world_bank'),
   ('wb-nga-growth','world_bank.nga_growth','world_bank'),
   ('wb-nga-percapita','world_bank.nga_percapita','world_bank'),
   ('wb-nga-oil-rents','world_bank.nga_oil_rents','world_bank'),
   ('wb-nga-broad-money','world_bank.nga_broad_money','world_bank'),
   ('wb-nga-lending-rate','world_bank.nga_lending_rate','world_bank'),
   ('wb-nga-real-interest','world_bank.nga_real_interest','world_bank'),
   ('wb-nga-deflator','world_bank.nga_deflator','world_bank'),
   ('wb-nga-remittances','world_bank.nga_remittances','world_bank'),
   ('wb-nga-fdi','world_bank.nga_fdi','world_bank'),
   ('wb-nga-reserves','world_bank.nga_reserves','world_bank'),
   ('wb-nga-fx-rate','world_bank.nga_fx_rate','world_bank'),
   ('wb-nga-agriculture','world_bank.nga_agriculture','world_bank'),
   ('wb-nga-manufacturing','world_bank.nga_manufacturing','world_bank'),
   ('wb-nga-urban','world_bank.nga_urban','world_bank'),
   ('eia-nga-production','eia.nga_production','eia'),
   ('eia-nga-consumption','eia.nga_consumption','eia'),
   ('eia-us-crude-production','eia.us_crude','eia'))
 and l.status='active' and l.allows_collection and l.raw_retention_days is null
 and nullif(btrim(l.contract_ref),'') is not null
 and (l.valid_from is null or l.valid_from<=current_date)
 and (l.valid_to is null or l.valid_to>=current_date)
$$;

-- stage_international and review_international already derive the annual
-- period, source URL and provider record id from nigeria_wdi_code.

drop policy if exists international_citations on public.source_records;
create policy international_citations on public.source_records for select to authenticated using (
 dataset_id in ('fred.us_fedfunds','world_bank.nga_inflation','world_bank.nga_population','world_bank.nga_unemployment',
   'world_bank.nga_growth','world_bank.nga_percapita','world_bank.nga_gdp',
   'world_bank.nga_oil_rents','world_bank.nga_broad_money','world_bank.nga_lending_rate','world_bank.nga_real_interest',
   'world_bank.nga_deflator','world_bank.nga_remittances','world_bank.nga_fdi','world_bank.nga_reserves',
   'world_bank.nga_fx_rate','world_bank.nga_agriculture','world_bank.nga_manufacturing','world_bank.nga_urban',
   'eia.us_crude','eia.nga_production','eia.nga_consumption')
 and payload is null and public.is_displayable_source(id)
 and exists(select 1 from public.economic_observations o where o.source_record_id=source_records.id and o.review_status='approved')
);

revoke all on function public.collection_licence(text) from public,anon,authenticated,service_role,sfi_collector;
grant execute on function public.collection_licence(text) to sfi_collector;
