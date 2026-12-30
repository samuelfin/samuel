"""Offline, pending-only PDF review packets. No network or database access."""
import argparse
import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader


def clean(text):
    """Join split character pairs and mark anything that cannot be saved as UTF-8."""
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")


def scan_page(path, index):
    import pypdfium2 as pdfium
    with pdfium.PdfDocument(str(path)) as pdf:
        page = pdf[index]
        scale = min(3, 3500 / max(page.get_size()))
        image = page.render(scale=scale).to_pil().convert("L")
        raw = b"P5\n%d %d\n255\n" % image.size + image.tobytes()
        # Rows are found by the wide gaps between columns, which Tesseract drops by default.
        result = subprocess.run(["tesseract", "stdin", "stdout", "--psm", "6",
                                 "-c", "preserve_interword_spaces=1"],
                                input=raw, capture_output=True, check=True, timeout=60)
        return result.stdout.decode("utf-8")


def packet(path: Path, ocr=False):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 64 * 1024**2:
        raise ValueError("Unsupported file")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        stream.seek(0)
        reader = PdfReader(stream, strict=True)
        if reader.is_encrypted or len(reader.pages) > 1500 or not reader.pages:
            raise ValueError("Manual review required")
        pages = []
        remaining = 5_000_000
        for index, page in enumerate(reader.pages):
            text = clean(page.extract_text(extraction_mode="layout") or "")
            method = "embedded"
            if not text.strip() and ocr:
                text = scan_page(path, index)
                method = "ocr"
            remaining -= len(text)
            if remaining < 0:
                raise ValueError("Oversized extraction")
            rows = []
            for line in text.splitlines():
                cells = re.split(r"\s{2,}", line.strip())
                if len(cells) > 1 and any(re.search(r"\d", c) for c in cells[1:]):
                    rows.append({"raw": line, "cells": cells})
            pages.append({"page": index + 1, "method": method if text.strip() else "needs_scan_review",
                          "text": text, "candidate_rows": rows})
    return {"file": path.name, "sha256": digest, "status": "pending",
            "extracted_at": datetime.now(timezone.utc).isoformat(), "pages": pages}


def batch(folder: Path, output: Path, ocr=False):
    output.mkdir(parents=True, exist_ok=True)
    failed = 0
    found = False
    for path in sorted(folder.iterdir()):
        if path.suffix.lower() != ".pdf":
            continue
        found = True
        try:
            data = packet(path, ocr)
            target = output / (data["sha256"] + (".ocr" if ocr else "") + ".json")
            # An empty packet is what an interrupted write used to leave behind.
            if target.exists() and target.stat().st_size:
                raise FileExistsError(target)
            temp = target.with_suffix(".tmp")
            try:
                temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                temp.replace(target)
            finally:
                temp.unlink(missing_ok=True)
            print(json.dumps({"file": path.name, "packet": target.name,
                              "scan_review": [p["page"] for p in data["pages"]
                                              if p["method"] == "needs_scan_review"]}))
        except FileExistsError:
            print(json.dumps({"file": path.name, "status": "already extracted"}))
        except Exception as exc:
            failed += 1
            print(json.dumps({"file": path.name, "manual_review": type(exc).__name__}))
    return 1 if failed or not found else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ocr", action="store_true")
    parser.add_argument("--authorised", required=True, action="store_true",
                        help="Confirm local extraction rights for every input")
    args = parser.parse_args()
    raise SystemExit(batch(args.folder, args.output, args.ocr))
