from __future__ import annotations

import json
import os
from urllib.parse import parse_qs, urlsplit


class UnlicensedSeries(RuntimeError):
    """The series has no active collection licence: nothing may be fetched for it."""


class CollectorWriter:
    def __init__(self, database_url: str | None = None) -> None:
        self.database_url = database_url or os.environ["COLLECTOR_DATABASE_URL"]
        parts = urlsplit(self.database_url)
        sslmode = parse_qs(parts.query).get("sslmode", [""])[0]
        if parts.scheme not in ("postgres", "postgresql") or sslmode not in ("verify-ca", "verify-full"):
            raise RuntimeError("Collector database connection must use PostgreSQL TLS certificate verification")

    def record(self, provider_id: str, dataset_id: str, items: list[dict[str, object]], trigger: str = "scheduled") -> dict[str, object]:
        import psycopg

        with psycopg.connect(self.database_url, connect_timeout=10, application_name="sfi-collector") as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    "select job_id, records_inserted, records_duplicate from public.record_collector_batch(%s,%s,%s::jsonb,%s)",
                    (provider_id, dataset_id, json.dumps(items), trigger),
                )
                row = cursor.fetchone()
                if row is None:
                    raise RuntimeError("Collector database returned no job result")
                return {"job_id": str(row[0]), "records_inserted": row[1], "records_duplicate": row[2]}

    def source_enabled(self, provider_id: str) -> bool:
        """True only when the database rights switch is on and an active licence allows collection."""
        import psycopg

        with psycopg.connect(self.database_url, connect_timeout=10, application_name="sfi-collector") as connection:
            with connection.cursor() as cursor:
                cursor.execute("select public.collector_source_enabled(%s)", (provider_id,))
                row = cursor.fetchone()
                return bool(row and row[0] is True)

    def existing_document_path(self, provider_id: str, dataset_id: str, digest: str) -> str | None:
        import psycopg

        with psycopg.connect(self.database_url, connect_timeout=10, application_name="sfi-collector") as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    "select public.collector_existing_document_path(%s,%s,%s)",
                    (provider_id, dataset_id, digest),
                )
                row = cursor.fetchone()
                return row[0] if row else None

    def record_failure(self, provider_id: str, dataset_id: str, trigger: str, error_code: str) -> str:
        import psycopg

        safe_code = "".join(char for char in error_code if char.isalnum() or char in "_.-")[:80] or "CollectorError"
        with psycopg.connect(self.database_url, connect_timeout=10, application_name="sfi-collector") as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    "select public.record_collector_failure(%s,%s,%s,%s)",
                    (provider_id, dataset_id, trigger, safe_code),
                )
                return str(cursor.fetchone()[0])

    def series_licence(self, series: str) -> str:
        import psycopg

        with psycopg.connect(self.database_url, connect_timeout=10) as db:
            row = db.execute("select public.collection_licence(%s)", (series,)).fetchone()
            if not row or not row[0]:
                raise UnlicensedSeries("No active collection licence")
            return str(row[0])

    def stage_series(self, series: str, licence: str, rows: list[dict[str, str]], trigger: str) -> dict:
        import psycopg

        with psycopg.connect(self.database_url, connect_timeout=10) as db:
            result = db.execute("select public.stage_international(%s,%s,%s::jsonb,%s)",
                                (series, licence, json.dumps(rows), trigger)).fetchone()
            return {"series": series, "inserted": result[0], "received": len(rows)}
