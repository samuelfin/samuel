# World Bank and EIA setup

## Nigeria energy

Migration `202612160001` adds two independent datasets. The existing EIA Windows task checks both with the same key as US production. Each requires a separate active licence. A failed series leaves the other successful submissions intact and returns a failed job exit code for retry.

| Nigeria series | EIA international product and activity | Period | Unit |
|---|---|---|---|
| Crude production including lease condensate | 57, 1 | Monthly | Thousand barrels per day |
| Petroleum and other liquids consumption | 5, 2 | Annual | Thousand barrels per day |

Use the international route with country NGA, country type c and unit TBPD. Only unflagged completed periods can enter pending review. Verify the release date against the source edition. The period end and import time do not establish it.

The EIA Nigeria reserves query returned coal, with no crude oil observations. The Nigeria brief cites OPEC for crude reserves. The Economy page links to the brief and the separate NUPRC oil and condensate declaration. No reserve values are ingested or displayed. Require an exact product, unit, effective date and publication rights before enabling a reserves feed.

These two Phase 7 collectors are independent. Each writes at most 12 periods per series per run to a private queue. The project ships no active licences, scheduled jobs, sample figures or credentials.

Migration `202612150004` adds five annual Nigeria series from WDI source 2. Each has its own dataset and licence. The World Bank job now checks six series, including GDP. It keeps successful series if another fails and returns a failed exit status so Windows can retry. Existing periods with unchanged values are skipped.

| Indicator | Source code | Reported unit |
|---|---|---|
| Consumer price inflation | FP.CPI.TOTL.ZG | annual percent |
| Population | SP.POP.TOTL | people |
| Unemployment, ILO modelled estimate | SL.UEM.TOTL.ZS | percent of labour force |
| Real GDP growth | NY.GDP.MKTP.KD.ZG | annual percent |
| GDP per capita | NY.GDP.PCAP.CD | current US dollars per person |

### Twelve more WDI series (20 December 2026)

Migration `202612200003` adds twelve annual Nigeria series, each with its own dataset. They ship without licences, so `collection_licence` returns nothing and the World Bank job skips them before any request. An unlicensed series no longer fails the daily run; network, parse and database errors still do. The WDI metadata API (`/v2/sources/2/series/<code>/metadata`) gave `License_Type` CC BY-4.0 for all twelve on 20 December 2026. Record a separate `data_licences` row per dataset, as described below, before any value is staged.

| Indicator | Source code | Reported unit | Sign |
|---|---|---|---|
| Oil rents | NY.GDP.PETR.RT.ZS | percent of GDP | ≥ 0, ≤ 100 |
| Broad money | FM.LBL.BMNY.GD.ZS | percent of GDP | ≥ 0 |
| Lending interest rate | FR.INR.LEND | percent | ≥ 0 |
| Real interest rate | FR.INR.RINR | percent | may be negative |
| Inflation, GDP deflator | NY.GDP.DEFL.KD.ZG | annual percent | may be negative |
| Personal remittances received | BX.TRF.PWKR.CD.DT | current US dollars | ≥ 0 |
| Foreign direct investment, net inflows | BX.KLT.DINV.CD.WD | current US dollars | may be negative |
| Total reserves including gold | FI.RES.TOTL.CD | current US dollars | ≥ 0 |
| Official exchange rate | PA.NUS.FCRF | naira per US dollar, period average | ≥ 0 |
| Agriculture, value added | NV.AGR.TOTL.ZS | percent of GDP | ≥ 0, ≤ 100 |
| Manufacturing, value added | NV.IND.MANF.ZS | percent of GDP | ≥ 0, ≤ 100 |
| Urban population | SP.URB.TOTL.IN.ZS | percent of total | ≥ 0, ≤ 100 |

The WDI exports and imports shares of GDP (NE.EXP.GNFS.ZS, NE.IMP.GNFS.ZS) returned only 1960 for Nigeria, and central government debt (GC.DOD.TOTL.GD.ZS) returned no values, so they are not added.

### SAMUEL database setup on 15 December 2026

The owner confirmed project `hwvzpsgusxnbdgcffgcw` for this World Bank import only. This does not resolve the separate pilot seeding or production launch gates. The project lacked the Phase 7 collection flag and role. Only those two idempotent prerequisites and migration `202612150002` were applied. Do not infer that the earlier document worker or other intervening migrations are deployed.

The World Bank and EIA imports use the same SAMUEL database. Each dataset has its own active collection and display licence. The World Bank import staged 12 annual records covering 2014–2025. The EIA import staged 12 monthly U.S. crude production records from October 2025 through September 2026. All 12 periods and values matched a fresh EIA response. Repeating each import inserted zero duplicates. Both batches await human review.

Both collectors use the staging login `sfi_wdi_worker`. It can look up licences and stage either series. It cannot approve observations, insert them directly or update licences. Each collector has its own enable flag.

### Automatic refreshes on the original Windows PC

Windows Task Scheduler runs `SAMUEL - world_bank refresh` daily at 07:00 and `SAMUEL - eia refresh` at 07:15 Lagos time. Both use `workers/collectors/refresh-international.ps1` with the corresponding provider. Keep the original Windows user signed in and the PC online. Missed runs can start when available. Failures retry up to three times at 20-minute intervals. Each run checks the latest 12 periods and stages changes for review. It cannot publish.

Open Task Scheduler Library to run, disable or check either task. A last run result of 0 means success. The tasks depend on this checkout, the local virtual environment, the Supabase CA certificate and Windows user-encrypted credentials. They do not run on the web host.

For manual refreshes on the original Windows account, run the following from the repository root in PowerShell 7.

```powershell
& {
    $ErrorActionPreference='Stop'
    $workerFile='workers/collectors/.env.world-bank.local'
    $secret=Get-Content -LiteralPath $workerFile | ConvertTo-SecureString
    $credential=[pscredential]::new('sfi_wdi_worker.hwvzpsgusxnbdgcffgcw',$secret)
    $ca=[uri]::EscapeDataString((Resolve-Path -LiteralPath '.env.supabase-ca.pem').Path)
    $env:COLLECTOR_DATABASE_URL="postgresql://$($credential.UserName):$($credential.GetNetworkCredential().Password)@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=$ca"
    $provider='eia' # Change to 'world_bank' for all six Nigeria series
    try {
        if ($provider -eq 'eia') {
            $secureKey=Get-Content -LiteralPath 'workers/collectors/.env.eia.local' | ConvertTo-SecureString
            $env:EIA_API_KEY=([pscredential]::new('eia',$secureKey)).GetNetworkCredential().Password.Trim()
            $env:SFI_EIA_ENABLED='1'
        } else {
            $env:SFI_WORLD_BANK_ENABLED='1'
        }
        & workers/collectors/.venv/Scripts/sfi-collect.exe $provider --trigger manual
    } finally {
        Remove-Item Env:COLLECTOR_DATABASE_URL,Env:EIA_API_KEY,Env:SFI_EIA_ENABLED,Env:SFI_WORLD_BANK_ENABLED -ErrorAction SilentlyContinue
    }
}
```

The local Next.js preview required `$env:NODE_USE_SYSTEM_CA='1'` before starting Node to validate the Supabase HTTPS chain on this machine. Keep certificate verification enabled. Verify each publication date against the source before approving. The API-wide update date alone does not establish an individual year's release date.

| Command | Exact dataset and source | Registration |
|---|---|---|
| `sfi-collect world_bank` | `world_bank.nga_gdp` · [Nigeria GDP, current US dollars](https://data.worldbank.org/indicator/NY.GDP.MKTP.CD?locations=NG) · WDI source 2, NY.GDP.MKTP.CD, annual | [Indicators API v2](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392-about-the-indicators-api-documentation) requires no key. |
| `sfi-collect eia` | `eia.us_crude` · [US field production](https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?f=M&n=PET&s=MCRFPUS2) · PET.MCRFPUS2.M, monthly, thousand barrels per day | [Register with EIA](https://www.eia.gov/opendata/register.php) using a monitored email, review the terms and store the emailed free key as `EIA_API_KEY` in the Python worker secret store. |

## Before enabling a source

1. Confirm the target database identity. Apply [the migration](../supabase/migrations/202612150002_international_series.sql) through the reviewed migration process. Use the [dedicated collector database login](phase7-collectors.md) with a verified TLS connection in `COLLECTOR_DATABASE_URL`. No bucket or storage identity is needed for these two routes. Never use the application service key for collection.
2. Record the provider, exact product, terms reference, effective dates and required attribution in a separate `data_licences` record per dataset. For the World Bank record [dataset terms](https://www.worldbank.org/ext/en/legal/terms-conditions/datasets), the indicator's CC BY 4.0 notice and underlying credits. For EIA record [API terms](https://www.eia.gov/opendata/terms-of-service.php) and [reuse guidance](https://www.eia.gov/about/copyrights_reuse.php). Verify the selected series is covered and has no conflicting third-party notice. Neither route covers Brent or any other series.
3. Link the reviewed licence ID on the matching dataset. The collector requires active status, a nonblank contract reference, collection rights and permission for indefinite evidence retention (`raw_retention_days` null). Keep display and dataset activation off until those rights are recorded. Keep export, redistribution, derived data and AI off. No settings here grant third-party rights.
4. Install from the repository root using Python 3.12 or newer. The worker reads process environment variables, not the Next.js environment file. Use a secret manager for the database URL and EIA key. Never put credentials in browser variables, logs or source control.

```powershell
py -m venv workers/collectors/.venv
& workers/collectors/.venv/Scripts/python.exe -m pip install ./workers/collectors
# Enable only the source with completed rights review.
$env:SFI_WORLD_BANK_ENABLED = "1"
& workers/collectors/.venv/Scripts/sfi-collect.exe world_bank --trigger manual
# Independently, after EIA registration and review
$env:SFI_EIA_ENABLED = "1"
& workers/collectors/.venv/Scripts/sfi-collect.exe eia --trigger manual
```

## Review and publication

### Correcting the December 2026 import

Migration `202612150003` adds a private correction queue. The operator staged the 24 entries in `docs/international-review-drafts-2026-12-15.csv` against the matching original approvals. On `/admin/international`, inspect each source group, deselect any unresolved entries and click the approval button for that source. The action uses the signed-in staff identity and selected draft IDs. Each batch commits together or fails if a selection is stale, duplicated or no longer licensed. An approval writes a new citation and observation version with the corrected note, retaining the original review. No scheduled job makes these decisions.

The GDP dates identify announced WDI updates for the matching archive versions. The EIA date identifies the checked edition of the monthly series. Earlier individual revision dates remain unconfirmed. The public history tables mark the original import dates as pending verification until corrected. Chart labels use billions of current US dollars and millions of barrels per day. Expand the tables for the provider units and precision. Both licences have derived data disabled.

At `/admin/international`, an analyst, editor or platform administrator checks each original source, the period, the scale and the value. Use the provider's verified release date for the observation or revision. A date is stored at midnight UTC as a date convention. Never substitute retrieval or review time. Leave unverified figures pending. Document the evidence in the review reason. API page 1 and the provider series plus period identify the record. The evidence digest covers the stored candidate.

### Verified values awaiting publication dates

Apply migration `202612170002_international_value_reviews.sql` before deploying the updated desk and Economy page. The migration itself approves no data.

For Nigerian WDI inflation and EIA crude production and petroleum consumption, a reviewer who has verified a figure against the source can leave the date blank and choose **Approve value, date pending**. Record the exact source edition, period, units, value comparison and outstanding date question. This option is unavailable for revisions to an existing dated observation. The database records the reviewer and actual review time separately and leaves the source publication date null.

The Economy history shows **Publication date pending verification**. Undated approvals stay outside the dated observation table, redistribution API and AI evidence. A newer candidate, lost display or collection rights, or a changed licence removes the value from that history. The original review remains on record.

When the provider confirms the date, enter it with the supporting evidence and choose **Confirm publication date**. The dated approval replaces the pending display and preserves both reviews. Choose **Withdraw value** with a reason to reject the candidate and remove it from display.

Approval requires an active dataset with its linked, current display licence. The decision and reviewer are recorded separately. Revised releases supersede earlier approvals only after review. Verify the exact period, unit and source credit on `/economy` as both an anonymous and a signed-in reader. Check that the public snapshot excludes these series. Repeating a run should insert zero rows if the readings did not change.

Manual runs fetch the most recent available window. The World Bank adapter skips missing or status-flagged rows. The EIA adapter checks the US geography and daily rate scale. Neither estimates missing values. The dashboard labels the period of the most recent approval. The backfill trigger labels the job only and does not fetch an unlimited history.

The scheduled script sets the selected provider's enable flag for that process. To pause automatic collection, disable its Windows task. Disable the dataset or revoke the licence separately to stop display.
