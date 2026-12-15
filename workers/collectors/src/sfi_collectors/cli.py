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

SOURCES = {
    "cbn": ("cbn.publications", "CBN_ROOT_URL", "CBN_ALLOWED_HOSTS", "SFI_CBN_REUSE_APPROVED"),
    "nbs": ("nbs.publications", "NBS_ROOT_URL", "NBS_ALLOWED_HOSTS", "SFI_NBS_WRITTEN_REUSE_APPROVED"),
    "issuer_ir": ("issuer_ir.documents", "ISSUER_ROOT_URL", "ISSUER_ALLOWED_HOSTS", "SFI_ISSUER_SOURCE_RIGHTS_CHECKED"),
    "ngx": ("ngx.documents", "NGX_ROOT_URL", "NGX_ALLOWED_HOSTS", "SFI_NGX_DOCUMENT_DETECTION_APPROVED"),
}


def _csv_env(name: str, defaults: str) -> frozenset[str]:
    return frozenset(value.strip().lower() for value in os.environ.get(name, defaults).split(",") if value.strip())


def collect(provider: str, trigger: str) -> dict[str, object]:
    if provider in SERIES:
        return collect_series(provider, trigger)
    if provider not in SOURCES:
        raise ValueError("Provider is not enabled for Phase 7 document discovery")
    dataset, root_key, hosts_key, rights_key = SOURCES[provider]
    if os.environ.get(rights_key) != "1":
        raise RuntimeError(f"{provider} collector is disabled until its rights gate is recorded")
    if provider == "nbs" and os.environ.get("SFI_NBS_WRITTEN_REUSE_APPROVAL_REF", "").strip() == "":
        raise RuntimeError("NBS collection requires the written reuse approval reference")
    rights_reference = os.environ.get(
        "SFI_NBS_WRITTEN_REUSE_APPROVAL_REF" if provider == "nbs" else "SFI_COLLECTOR_RIGHTS_REFERENCE", ""
    ).strip()
    if not rights_reference:
        raise RuntimeError("Record the source rights confirmation reference before collecting")
    root = os.environ.get(root_key)
    if not root:
        raise RuntimeError(f"Configure the fixed allowlisted source URL in {root_key}")
    defaults = {"cbn": "cbn.gov.ng", "nbs": "nigerianstat.gov.ng", "issuer_ir": "", "ngx": "ngxgroup.com"}[provider]
    hosts = _csv_env(hosts_key, defaults)
    if not hosts:
        raise RuntimeError(f"Configure a host allowlist in {hosts_key}")

    discovered = discover_documents(root, hosts)
    store = PendingObjectStore()
    writer = CollectorWriter()
    items: list[dict[str, object]] = []
    for uri, title, body, mime_type in discovered:
        digest_doc = DiscoveredDocument(provider, dataset, title or "Untitled source document", uri, body, mime_type)
        storage_path = writer.existing_document_path(provider, dataset, digest_doc.digest)
        if storage_path is None:
            storage_path = store.put(digest_doc.digest, body, mime_type)
        try:
            extraction = extract_document(body, mime_type)
            extraction_status = "succeeded"
            error_message = None
        except Exception as exc:  # Encrypted, malformed and unsupported documents remain pending for a person.
            extraction = {"kind": "extract_failed", "message": "Extraction failed; manual review is required"}
            extraction_status = "failed"
            error_message = type(exc).__name__
        checks = document_checks(title, uri, body, mime_type)
        candidate = DiscoveredDocument(
            provider_id=provider, dataset_id=dataset, title=title or "Untitled source document",
            source_uri=uri, body=body, mime_type=mime_type,
            kind="statistical_release" if provider in ("cbn", "nbs") else ("announcement" if provider == "ngx" else "other"),
            metadata={"rights_gate": "operator-confirmed", "rights_reference": rights_reference,
                      "extractor": "pypdf/csv", "extraction_status": extraction_status},
            quality_checks=checks,
        )
        item = candidate.rpc_item(storage_path)
        item["extraction"] = {"output": extraction, "status": extraction_status, "error_message": error_message}
        items.append(item)
    return writer.record(provider, dataset, items, trigger)


def main() -> None:
    parser = argparse.ArgumentParser(description="Collect pending documents or statistical series")
    parser.add_argument("provider", choices=(*SOURCES, *SERIES))
    parser.add_argument("--trigger", choices=("manual", "scheduled", "backfill"), default="manual")
    args = parser.parse_args()
    try:
        print(json.dumps(collect(args.provider, args.trigger)))
    except Exception as exc:
        if args.provider in SERIES:
            print(f"{args.provider} collection failed: {type(exc).__name__}", file=sys.stderr)
            raise SystemExit(1) from None
        dataset = SOURCES[args.provider][0]
        try:
            CollectorWriter().record_failure(args.provider, dataset, args.trigger, type(exc).__name__)
        except Exception:
            pass
        print(f"collector failed: {type(exc).__name__}; details omitted from logs", file=sys.stderr)
        raise SystemExit(1) from exc


if __name__ == "__main__":
    main()
