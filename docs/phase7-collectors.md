# Phase 7 collectors

This implements the Phase 7 sequence in `docs/blueprints/SFI_ARCHITECTURE_V2.md`
and the separate-worker boundary in `docs/ARCHITECTURE_AND_DATA_MODEL.md`.
Collectors feed the existing one data core through provider/dataset records;
they do not add a second source of truth or write to public product surfaces.
The covered roadmap items are CBN/NBS document collection, issuer/NGX document
detection, content-hash change detection, and quality checks. Results remain in
the existing ingestion, provenance, document, and extraction tables for the
human review flow.

The Python worker in `workers/collectors` discovers configured official pages,
downloads supported documents to a private S3-compatible bucket, hashes and
classifies them, extracts bounded PDF/CSV text, checks basic quality, and submits
one batch to `public.record_collector_batch`. Database rows and extracted text
remain pending candidates. This worker never writes an observation, statement,
or approval.

## Rights gates

Source roots and allowed hosts are explicit operator configuration; a page cannot
change the target host or collector settings. No source runs by default.

- CBN: the site legal disclaimer permits copying with express attribution, while
  the app's provider registry still marks reuse terms unconfirmed. Set
  `SFI_CBN_REUSE_APPROVED=1` only after recording the internal rights decision
  in `SFI_COLLECTOR_RIGHTS_REFERENCE`.
- NBS: its [terms](https://www.nigerianstat.gov.ng/page/terms) prohibit
  redistribution or sale without written agreement and limit use to statistical
  and scientific research. Do not download NBS documents until written reuse
  permission is secured; then set `SFI_NBS_WRITTEN_REUSE_APPROVED=1` and
  `SFI_NBS_WRITTEN_REUSE_APPROVAL_REF`.
- Issuer IR: each source domain needs a documented per-document rights review;
  set `SFI_ISSUER_SOURCE_RIGHTS_CHECKED=1` and
  `SFI_COLLECTOR_RIGHTS_REFERENCE` only for reviewed domains.
- NGX document detection has a path but remains off pending rights review
  (`SFI_NGX_DOCUMENT_DETECTION_APPROVED=1`). NGX/FMDQ market feeds and prices
  remain off pending licence and authorised-vendor approvals.

- OPEC reports (Samuel Vault Stage E): OPEC publications are copyrighted and
  reuse terms are unconfirmed. Set `SFI_OPEC_REUSE_APPROVED=1` only after OPEC
  confirms terms in writing. Collected OPEC documents are stored as
  `licence_class = 'unverified'` and cannot display.
- EIA reports (Samuel Vault Stage E): `sfi-collect eia_reports` with
  `EIA_REPORTS_ROOT_URL` and `SFI_EIA_REPORTS_APPROVED=1`. This is separate from
  the `eia` statistical-series collector.

Every document source also has a database switch,
`collector.<provider>.rights_approved` in `platform_settings`, default off. The
worker calls `collector_source_enabled` before it fetches anything, and
`record_collector_batch` re-checks the switch and the collection licence. Each
collected document runs through the Vault rule-based auto-tagger, which writes
pending sector tags for Vault · Sector review.

The CBN terms statement follows its [official legal disclaimer](https://www.cbn.gov.ng/Legal.html).
NBS reuse restrictions are more limited, so the worker's NBS switch requires a
written approval reference. For the separate World Bank and EIA statistical
collectors, see [International series setup](international-series-setup.md).

## Database and storage setup

Apply the migration through the normal reviewed migration process. It creates a
`NOLOGIN` role named `sfi_collector`, grants it execute on pending-only RPCs,
and gives it no direct table rights. Provision a dedicated database login
separately, grant it membership in `sfi_collector`, and use a TLS-verified
`COLLECTOR_DATABASE_URL` with `sslmode=verify-full` (or `verify-ca`); never use
the Supabase service key.

The S3 writer targets the existing private `source-documents` bucket so the
document desk can sign its files. Do **not** use Supabase's generated S3 access
keys: Supabase documents that they bypass RLS and cover every bucket. Instead,
create a dedicated, confirmed Auth user with no staff role, add its user id to
`public.collector_identities` through a privileged operator session, and set
`COLLECTOR_SUPABASE_URL`, `COLLECTOR_SUPABASE_ANON_KEY`,
`COLLECTOR_AUTH_EMAIL`, and `COLLECTOR_AUTH_PASSWORD`. Configure
`COLLECTOR_S3_ENDPOINT` and `COLLECTOR_S3_REGION` from the project's S3 settings;
the worker uses that user's short-lived JWT as the S3 session token. The storage
RLS policy allows that identity to insert only objects under
`collector-pending/`; reads, updates and deletes remain denied. Supabase's S3
[session-token authentication](https://supabase.com/docs/guides/storage/s3/authentication)
honors the Storage RLS policies.

Before a provider can submit a batch, a human must add an active `data_licences`
record for it with `allows_collection=true`. This collection permission is
separate from the display/redistribution permissions needed to activate a
dataset. The RPC checks the rights record itself, so setting an environment
switch alone cannot bypass the gate.

Example local installation and one manually invoked run:

```powershell
cd workers/collectors
py -m pip install .
$env:COLLECTOR_DATABASE_URL = "postgresql://...?sslmode=verify-full"
$env:COLLECTOR_SUPABASE_URL = "https://project-ref.supabase.co"
$env:COLLECTOR_SUPABASE_ANON_KEY = "..."
$env:COLLECTOR_AUTH_EMAIL = "collector@example.invalid"
$env:COLLECTOR_AUTH_PASSWORD = "..."
$env:COLLECTOR_S3_ENDPOINT = "https://project-ref.storage.supabase.co/storage/v1/s3"
$env:COLLECTOR_S3_REGION = "..."
$env:CBN_ROOT_URL = "https://www.cbn.gov.ng/"
$env:CBN_ALLOWED_HOSTS = "www.cbn.gov.ng,cbn.gov.ng"
$env:SFI_CBN_REUSE_APPROVED = "1"
$env:SFI_COLLECTOR_RIGHTS_REFERENCE = "internal-rights-record"
sfi-collect cbn --trigger manual
```

Do not place credentials in repository files or logs. No scheduled workflow is
enabled until the source rights, database login, storage identity, and Phase 6
launch gates have been reviewed. `record_collector_batch` enforces provider to
dataset mapping, HTTPS and official CBN/NBS hosts, payload and document limits,
deduplication, quality outcomes, and pending-only document rows. SQL access is
granted only through those RPCs; the Auth identity can only upload objects into
the pending prefix and cannot read them or update a document to approved.

## Operational limits

Only configured roots and same-allowlist links are followed, redirects are
bounded with up to four attempts for transient HTTP/network failures, private IP destinations and proxies are refused, responses are capped
at 50 MiB, each run stages at most 25 documents/100 MiB across eight HTML pages,
and the database batch is capped at 12 MiB. PDF extraction is capped at 100 pages
and 200,000 characters per document. XLS files are staged but not extracted.
Reviewers must verify source page, reporting period, units, licence, and every
extracted figure against the original before entering approved domain records.
