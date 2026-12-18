# FRED monthly rate

The Windows worker reads the encrypted key from workers/collectors/.env.fred.local under the same account that ran save-fred-key.ps1. No web key is needed. The only series enabled by this adapter is the [effective federal funds rate](https://fred.stlouisfed.org/series/FEDFUNDS) from the Board of Governors, H.15, via FRED. See the [API terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html).

Apply migration 202612180002 after the international series migrations. It creates metadata only. Link fred.us_fedfunds to a reviewed active collection and display licence before starting the job. Keep redistribution, export and AI processing disabled. Disable the Windows task or revoke collection on the licence to stop refreshes.

Run workers/collectors/refresh-international.ps1 -Provider fred from the configured Windows installation. The CLI uses SFI_FRED_ENABLED=1 and FRED_API_KEY only in the worker process. It requests the latest twelve monthly levels, skips missing markers, rejects incomplete payloads and stages changes for staff review. The observation date identifies a month. Neither that date nor the retrieval date establishes the publication date. Verify source release evidence before approving in /admin/international. Only approved values with display rights appear on /economy.
