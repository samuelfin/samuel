from __future__ import annotations

import argparse
import json
import os
import sys

from .discovery import discover_documents
from .extract import extract_document
from .models import DiscoveredDocument
from .quality import document_checks
from .storage import PendingObjectStore
from .writer import CollectorWriter
from .international import SERIES, collect_series

# CLI name -> (provider id, dataset, root URL env, host allowlist env, rights env,
#              default allowed hosts, document kind). Every source is off until its
# operator rights switch is set here AND the database switch
# collector.<provider>.rights_approved is on with an active collection licence.
SOURCES = {
    "nuprc": ("nuprc", "nuprc.publications", "NUPRC_ROOT_URL", "NUPRC_ALLOWED_HOSTS",
              "SFI_NUPRC_REUSE_APPROVED", "nuprc.gov.ng", "statistical_release"),
    "cbn": ("cbn", "cbn.publications", "CBN_ROOT_URL", "CBN_ALLOWED_HOSTS", "SFI_CBN_REUSE_APPROVED",
            "cbn.gov.ng", "statistical_release"),
    "nbs": ("nbs", "nbs.publications", "NBS_ROOT_URL", "NBS_ALLOWED_HOSTS", "SFI_NBS_WRITTEN_REUSE_APPROVED",
            "nigerianstat.gov.ng", "statistical_release"),
    "issuer_ir": ("issuer_ir", "issuer_ir.documents", "ISSUER_ROOT_URL", "ISSUER_ALLOWED_HOSTS",
                  "SFI_ISSUER_SOURCE_RIGHTS_CHECKED", "", "other"),
    "ngx": ("ngx", "ngx.documents", "NGX_ROOT_URL", "NGX_ALLOWED_HOSTS", "SFI_NGX_DOCUMENT_DETECTION_APPROVED",
            "ngxgroup.com", "announcement"),
    "opec": ("opec", "opec.publications", "OPEC_ROOT_URL", "OPEC_ALLOWED_HOSTS", "SFI_OPEC_REUSE_APPROVED",
             "opec.org", "statistical_release"),
    "eia_reports": ("eia", "eia.publications", "EIA_REPORTS_ROOT_URL", "EIA_REPORTS_ALLOWED_HOSTS",
                    "SFI_EIA_REPORTS_APPROVED", "eia.gov", "statistical_release"),
}


class RightsNotApproved(RuntimeError):
    """A source is switched off. Not a failure: nothing is fetched and no row is written."""


def _csv_env(name: str, defaults: str) -> frozenset[str]:
    return frozenset(value.strip().lower() for value in os.environ.get(name, defaults).split(",") if value.strip())


def collect(provider: str, trigger: str) -> dict[str, object]:
    if provider in SERIES:
        return collect_series(provider, trigger)
    if provider not in SOURCES:
        raise ValueError("Provider is not enabled for Phase 7 document discovery")
    provider_id, dataset, root_key, hosts_key, rights_key, default_hosts, kind = SOURCES[provider]
    if os.environ.get(rights_key) != "1":
        raise RightsNotApproved(f"{provider} collector is disabled until its rights gate is recorded")
    if provider == "nbs" and os.environ.get("SFI_NBS_WRITTEN_REUSE_APPROVAL_REF", "").strip() == "":
        raise RightsNotApproved("NBS collection requires the written reuse approval reference")
    rights_reference = os.environ.get(
        "SFI_NBS_WRITTEN_REUSE_APPROVAL_REF" if provider == "nbs" else "SFI_COLLECTOR_RIGHTS_REFERENCE", ""
    ).strip()
    if not rights_reference:
        raise RightsNotApproved("Record the source rights confirmation reference before collecting")
    root = os.environ.get(root_key)
    if not root:
        raise RuntimeError(f"Configure the fixed allowlisted source URL in {root_key}")
    hosts = _csv_env(hosts_key, default_hosts)
    if default_hosts and any(host != default_hosts and not host.endswith("." + default_hosts) for host in hosts):
        raise RuntimeError("Source domain does not match provider")
    if not hosts:
        raise RuntimeError(f"Configure a host allowlist in {hosts_key}")

    writer = CollectorWriter()
    # The database is the record of rights: check it before fetching anything.
    if not writer.source_enabled(provider_id):
        raise RightsNotApproved(f"{provider} collection rights are not approved in the database")

    discovered = discover_documents(root, hosts)
    store = PendingObjectStore()
    items: list[dict[str, object]] = []
    for uri, title, body, mime_type in discovered:
        digest_doc = DiscoveredDocument(provider_id, dataset, title or "Untitled source document", uri, body, mime_type)
        storage_path = writer.existing_document_path(provider_id, dataset, digest_doc.digest)
        if storage_path is None:
            storage_path = store.put(digest_doc.digest, body, mime_type)
        try:
            extraction = extract_document(body, mime_type)
            # Bound escaped JSON, including multi-byte text, before submitting a batch.
            parts = extraction.get("pages", extraction.get("rows", []))
            while parts and len(json.dumps(extraction).encode()) > 250_000:
                del parts[len(parts) * 3 // 4:]
                extraction["truncated"] = True
            extraction_status = "succeeded"
            error_message = None
        except Exception as exc:  # Encrypted, malformed and unsupported documents remain pending for a person.
            extraction = {"kind": "extract_failed", "message": "Extraction failed; manual review is required"}
            extraction_status = "failed"
            error_message = type(exc).__name__
        checks = document_checks(title, uri, body, mime_type)
        candidate = DiscoveredDocument(
            provider_id=provider_id, dataset_id=dataset, title=title or "Untitled source document",
            source_uri=uri, body=body, mime_type=mime_type, kind=kind,
            metadata={"rights_gate": "operator-confirmed", "rights_reference": rights_reference,
                      "extractor": "pypdf/csv", "extraction_status": extraction_status},
            quality_checks=checks,
        )
        item = candidate.rpc_item(storage_path)
        item["extraction"] = {"output": extraction, "status": extraction_status, "error_message": error_message}
        items.append(item)
    return writer.record(provider_id, dataset, items, trigger)


def main() -> None:
    parser = argparse.ArgumentParser(description="Collect pending documents or statistical series")
    parser.add_argument("provider", choices=(*SOURCES, *SERIES))
    parser.add_argument("--trigger", choices=("manual", "scheduled", "backfill"), default="manual")
    args = parser.parse_args()
    try:
        print(json.dumps(collect(args.provider, args.trigger)))
    except RightsNotApproved as exc:
        # A switched-off source writes nothing, not even a failed job (attack test #26).
        print(f"{args.provider} skipped: {exc}", file=sys.stderr)
        raise SystemExit(2) from None
    except Exception as exc:
        if args.provider in SERIES:
            print(f"{args.provider} collection failed: {type(exc).__name__}", file=sys.stderr)
            raise SystemExit(1) from None
        provider_id, dataset = SOURCES[args.provider][0], SOURCES[args.provider][1]
        try:
            CollectorWriter().record_failure(provider_id, dataset, args.trigger, type(exc).__name__)
        except Exception:
            pass
        print(f"collector failed: {type(exc).__name__}; details omitted from logs", file=sys.stderr)
        raise SystemExit(1) from exc


if __name__ == "__main__":
    main()
