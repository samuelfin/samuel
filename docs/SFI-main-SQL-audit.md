# Samuel Fin main database | 16 December 2026

Read-only comparison of the main project `hwvzpsgusxnbdgcffgcw` and the 53-migration development baseline `heghdoakirxqkzxsczak`. No changes were made to the main database.

Main records 41 of the 53 migration versions. Its public schema has 65 tables versus 75 on development. Comparing the installed objects shows why rerunning all 12 files would be unsafe.

| Migration | Finding on main |
| --- | --- |
| 202612130001, 202612130002 | Public offer tables and projection functions exist. Reconcile the unrecorded versions before any replay. |
| 202612140001, 202612140002 | Public account and calendar objects exist. Check grants, policies and account triggers against the files before marking either complete. |
| 202612140003 | Partial. The collector role and collection permission column exist. The identity table, document worker functions, upload policy and four publication datasets are missing. |
| 202612140004 | Missing six AI and event tables, plus related functions and policies. Keep generation disabled. |
| 202612140005 | Missing API keys, rate windows, usage records, API functions, free tier API entitlement and compiled financials setting. |
| 202612150001 | Missing create_organisation_with_owner and manage_organisation_member. |
| 202612150003, 202612150004, 202612160001 | International corrections objects and the Nigerian World Bank and EIA series exist. Verify grants and licensing before reconciling history. |
| 202612160002 | Public offer currency fix depends on the missing Phase 9 API. Apply after 202612140005. |

## Earlier differences

Nine shared functions still differ after normalizing whitespace and removing line comments. Review them individually before deployment.

- Company and person history — `upsert_company_profile`, `company_slug_for_former_slug`, `person_slug_for_former_slug`.
- Financial entry — `upsert_statement_line`, `record_statement`, `close_suggestion_batch`.
- Publication and provenance — `corporate_action_is_published`, `guard_company_rename_sources`, `guard_company_succession_sources`. The last function references `review_status` on main and `status` in development.

The `company_metric_values` view and eight policy expressions also differ in their database representations. Check semantics before changing them. This comparison did not certify every constraint, grant, licence or stored row.

Before making any changes, verify a backup and restore, rehearse a targeted migration against an isolated copy, then compare permissions, function behaviour and migration history again. Keep production collection, AI generation and financial redistribution gates intact.
