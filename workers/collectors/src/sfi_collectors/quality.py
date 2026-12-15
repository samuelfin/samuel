from __future__ import annotations

from .models import QualityCheck


def document_checks(title: str, url: str, body: bytes, mime_type: str) -> tuple[QualityCheck, ...]:
    checks: list[QualityCheck] = []
    checks.append(QualityCheck("title_present", "pass" if title.strip() else "fail"))
    checks.append(QualityCheck("https_source", "pass" if url.startswith("https://") else "fail"))
    checks.append(QualityCheck("non_empty_body", "pass" if body else "fail", {"bytes": len(body)}))
    supported = mime_type in {
        "application/pdf", "text/csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
    }
    checks.append(QualityCheck("supported_mime", "pass" if supported else "fail", {"mime_type": mime_type}))
    return tuple(checks)
