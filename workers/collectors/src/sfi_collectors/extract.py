from __future__ import annotations

import csv
import io


def extract_document(body: bytes, mime_type: str) -> dict[str, object]:
    """Return bounded machine text as a review candidate; never creates domain figures."""
    if mime_type == "application/pdf":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(body), strict=True)
        if reader.is_encrypted:
            raise ValueError("Encrypted PDF requires manual review")
        pages = []
        clipped = False
        remaining = 200_000
        for index, page in enumerate(reader.pages[:100], start=1):
            text = page.extract_text() or ""
            kept = text[:min(4000, remaining)]
            clipped |= len(text) != len(kept)
            pages.append({"page": index, "text": kept})
            remaining -= len(kept)
            if remaining <= 0:
                break
        return {"kind": "text_extract", "pages": pages, "truncated": clipped or len(reader.pages) > len(pages) or remaining <= 0}
    if mime_type == "text/csv":
        text = body.decode("utf-8-sig", errors="replace")
        rows = []
        used = 0
        for row in csv.reader(io.StringIO(text)):
            size = sum(len(cell) for cell in row)
            if len(rows) >= 500 or used + size > 200_000:
                break
            rows.append([cell[:4000] for cell in row])
            used += size
        return {"kind": "tabular_extract", "rows": rows, "truncated": len(text.splitlines()) > len(rows) or used >= 200_000}
    return {"kind": "unsupported_extract", "message": "Document queued for manual review"}
