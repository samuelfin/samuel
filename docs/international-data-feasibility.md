# SAMUEL | International data feasibility

15 December 2026 · Research only · No collection or publication approval

## Decision

Start the rights review with a World Bank monthly commodity series and one EIA energy series. Ask FRED and UN Comtrade for written terms in parallel. Use the original publisher wherever its licence supports an auditable history. Keep Nigeria’s official releases separate from international comparisons.

The three Google conversations are leads. The linked provider documents below are the evidence for decisions. No account was opened, key tested, licence accepted or permission request sent. No commercial quote is assumed.

## FRED

The [FRED API](https://fred.stlouisfed.org/docs/api/fred/) supports incremental series queries in v1 and release-wide retrieval in v2. Neither solves SAMUEL’s rights problem.

- Both [v1](https://fred.stlouisfed.org/docs/api/api_key.html) and [v2](https://fred.stlouisfed.org/docs/api/fred/v2/api_key.html) specify a key per application and each user's own key. Obtain an explicit answer on a service account before considering a shared backend.
- The [service terms](https://fred.stlouisfed.org/legal/terms/) restrict storage, caching, archiving and database incorporation, including through the API. They also restrict access for software development or training, including AI. A live proxy would still leave rights and review unresolved. Do not build from FRED payloads or feed them to SAMUEL AI.
- The [copyright guidance](https://fred.stlouisfed.org/legal/) allows some labelled series in attributed client reports and newsletters. Check each series and its original owner. A dashboard, historical database, CSV download and downstream API are separate uses. A public-domain label alone does not resolve the access terms.
- If cleared, implement the exact prominent non-endorsement statement, link and user agreement language in the [API terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html). Preserve notices. Avoid logos and any suggestion of endorsement.

| Reference series | Use in SAMUEL | Preferred route to assess |
|---|---|---|
| [DGS10](https://fred.stlouisfed.org/series/DGS10) | US ten-year benchmark alongside Nigerian dollar debt | [Treasury daily XML](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed). Verify definition, tenor and observation date before comparing. |
| [FEDFUNDS](https://fred.stlouisfed.org/series/FEDFUNDS) | Monthly effective US rate alongside CBN policy history | Review the original release. A monthly effective rate differs from a policy target or a daily fixing. |
| [DTWEXBGS](https://fred.stlouisfed.org/series/DTWEXBGS) | Broad dollar strength alongside USD/NGN | Review the Federal Reserve Board release. Keep the index distinct from DXY and the naira exchange rate. |
| [DCOILBRENTEU](https://fred.stlouisfed.org/series/DCOILBRENTEU) | European Brent spot benchmark | Check EIA directly. Keep Bonny Light, spot prices and futures separate. |

Only if expressly permitted, use v1 [series observations](https://fred.stlouisfed.org/docs/api/fred/series_observations.html) for an allowlist. Inspect metadata, source and rights first. Request original units and native frequency, preserve real-time dates and revisions, reject missing markers as values, and redact credentials from URLs and logs. Do not assume a fixed request quota.

## UN Comtrade

**Proposed first question** — What changed in Nigeria’s imports and exports of refined petroleum products after domestic refining expanded? Trade flows alone cannot establish why they changed or identify a refinery.

The [subscription table](https://comtrade.un.org/en/subscriptions) lists 500 daily calls and 100,000 records per data call for registered free access. Premium increases capacity. The [licence](https://comtrade.un.org/en/license-agreement) restricts automation, copying, publication and commercial exploitation without written permission, subject to applicable law. Request written scope from the Director, UN Statistics Division at comtrade@un.org before scheduling requests. Confirm any exceptions for small extracts, derived charts and commercial data products.

After clearance, use the [developer portal](https://comtradedeveloper.un.org/) to confirm current request fields and code lists. Begin with Nigeria as reporter, world as partner, monthly merchandise imports and exports separately, HS 2709 and 2710 separately. Confirm classification edition and descriptions before use. HS 2710 covers more than petrol. Do not infer petrol-specific volumes from the heading.

- Check monthly availability first. If only annual observations exist, present them separately. Never extrapolate to months.
- Retain reporter, partner, second partner where present, period, flow, classification revision, commodity code, customs and transport dimensions, valuation basis, currency, net weight, quantity unit, flags and release date. Distinguish reported from estimated or mirror data. Exclude estimates from reported series.
- Avoid adding world totals to partners or parent headings to subheadings. Treat missing quantities as missing. Check truncation and reconcile like-for-like totals with NBS. Record discrepancies for human review.
- This multidimensional feed needs a reviewed mapping before implementation. Start with a few fixed series if approved. An unrestricted trade explorer is a separate scope decision.

## Other providers

| Source | Practical route and decision |
|---|---|
| World Bank | [Indicators v2](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392-about-the-indicators-api-documentation) is a keyless route for Nigerian and peer-country macro indicators. Check the licence per indicator. For commodities use the [Pink Sheet files](https://www.worldbank.org/en/research/commodity-markets) and match the exact file to the [CC BY 4.0 catalogue record](https://datacatalog.worldbank.org/search/dataset/0038238/commodity-prices-history-and-projections). Start with historical monthly Brent in USD per barrel. Credit source, link licence, state changes and check third-party exceptions. Keep forecasts separate. |
| US EIA | [API v2 Brent selector](https://www.eia.gov/opendata/browser/petroleum/pri/spt?series=RBRTE) offers a candidate for the homepage. Confirm daily frequency, units, original supplier and publication lag. [API terms](https://www.eia.gov/opendata/terms-of-service.php) allow display and analysis. [Reuse guidance](https://www.eia.gov/about/copyrights_reuse.php) excludes protected items. Check source notes before publishing or distributing. Label observations by date and never describe them as live quotes. |
| IMF | [SDMX 2.1 and 3.0](https://data.imf.org/en/Resource-Pages/IMF-API) support international comparisons. Seek [commercial permission](https://www.imf.org/en/about/copyright-and-terms) at copyright@imf.org. Keep forecasts, estimates and release vintages apart from Nigerian actuals. |
| AfDB | [SDMX service](https://datamanager.afdb.org/ws/nsi_ws/) is a technical lead for African peer comparisons. Verify current dataflows and dataset rights. Uganda’s portal terms cannot establish rights for every AfDB dataset. |
| UNCTAD | Consider FDI and shipping indicators. The [Data Hub FAQ](https://unctadstat.unctad.org/EN/FAQ.html) identifies CC BY 3.0 IGO but its [copyright page](https://unctadstat.unctad.org/EN/Copyright.html) is restrictive. Confirm the exact export, automated access and controlling licence in writing. No supported public API verified here. |
| OPEC and IEA | [OPEC](https://www.opec.org/terms-and-conditions.html) restricts commercial copying. [IEA](https://www.iea.org/terms) excludes standalone datasets and its Oil Market Report from the general open grant. Request product-specific rights. No open commercial feed established. |
| CBN, NBS and NUPRC | Prioritise local official releases. [CBN’s disclaimer](https://www.cbn.gov.ng/Legal.html) permits copying with express credit subject to exceptions. Record the decision separately for automated collection and customer redistribution. Retain existing document gates for NBS and NUPRC. Customer bank-account APIs do not supply these macro series. |
| NGX, FMDQ and S&P | Obtain scope-specific quotes from [NGX](https://ngxgroup.com/exchange/data/data-pricing-policies-contracts/), [FMDQ](https://fmdqgroup.com/exchange/market-data/) and [S&P DJI](https://www.spglobal.com/spdji/en/about-us/data-index-licensing/). Confirm vendor status, allowed delay, history and user reporting. A broker or aggregator subscription alone does not establish onward rights. |

## Fit with the repository

The [V2 blueprint](blueprints/SFI_ARCHITECTURE_V2.md) anticipates macro APIs and commodities. The [registry](../lib/providers/registry.ts) currently lacks these international providers. The [Python collector](phase7-collectors.md) processes documents into pending evidence. It does not directly approve observations. The homepage Brent slot in [MarketIndicatorStrip](../components/public/market-indicator-strip.tsx) is currently a placeholder.

1. Record the exact dataset, owner, licence version, expiry, attribution and separate permissions for automated retrieval, evidence retention, public display, subscriber display, derived charts, downloads, onward API and AI. Unknown permissions remain off. Resolve any conflict between deletion terms and immutable records before collecting.
2. After approval, add one disabled adapter per provider with allowlisted hosts, private credentials, quotas, bounded retries and a kill switch. Extend the pending ingestion path for structured responses. Retain permitted evidence, retrieval timestamp, document and page or API record locator, period, units, original value, transformation, revision and hash. Never invent a page number.
3. Require human verification and an active display licence before showing an observation. Preserve corrections as new versions. Missing figures read “Pending verification.” Route a cleared series through the public snapshot and economy views. Keep the [customer Data API](phase9-data-api.md) off for each dataset until redistribution is expressly authorised.
4. Verify revision replay, duplicates, missing values, unit and frequency changes, outdated licences, kill switches, provider outages and attempts to export display-only data. Run full tests and typecheck before release.

## Draft permission request

**Subject — Commercial use of selected economic series in SAMUEL Financial Intelligence**

We are developing a Nigerian financial research platform. May we retrieve the listed series automatically, retain source evidence and historical revisions for audit, and publish selected observations and original charts on public pages and in subscriber accounts? Please specify whether these uses extend to newsletters, downloadable tables, calculated indicators and a customer-facing API. We can disable each channel separately. We propose no AI use under this request.

Please confirm the permitted authentication model, attribution, third-party clearances, retention and deletion rules, usage limits, reporting requirements, fees and applicable agreement. We will keep collection and publication disabled until the relevant permissions are documented.

For FRED, attach the four IDs above and request explicit coverage of development, central credentials, storage and audit history. For UNSD, attach the Nigeria trade filters above and ask whether a separate dissemination agreement is required. For IMF, list the intended dataflows and release vintages.
