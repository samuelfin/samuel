"""Private staging worker for the Vault upload desk. Never connects to a publisher or database."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from datetime import datetime, timezone

from pypdf import PdfReader
from .pdf_batch import clean, scan_page

RULES = [
    ("Contents", "library", r"table of contents|contents|index"),
    ("Auditor report", "audit", r"independent auditor|audit report|auditor.s report"),
    ("Notes", "financials", r"notes to the|notes to .*financial statements|significant accounting policies"),
    ("Cash flows", "financials", r"(?:statement[s]? of )?cash flows?"),
    ("Financial position", "financials", r"balance sheet|statement[s]? of financial position"),
    ("Income statement", "financials", r"income statement|statement[s]? of (?:profit|comprehensive income)|profit and loss"),
    ("Equity", "financials", r"statement[s]? of changes in equity"),
    ("Leadership", "people", r"board of directors|directors. profiles|management team|executive management"),
    ("Governance", "governance", r"corporate governance|directors. report"),
    ("Ownership", "companies", r"shareholder information|shareholding structure|ownership structure"),
    ("Corporate actions", "actions", r"dividend|bonus issue|rights issue"),
    ("Management commentary", "newsroom", r"chairman.s (?:statement|address)|chief executive.s review|management discussion"),
    ("Economic releases", "economy", r"economic (?:outlook|indicators)|consumer price index|monetary policy|gross domestic product"),
    ("Segment information", "sectors", r"segment (?:reporting|information)|operating segments?|business segments?"),
    ("Risk management", "risk", r"risk management|financial risks?"),
    ("Sustainability", "sectors", r"sustainability|environmental.social|esg report"),
    ("Company profile", "companies", r"corporate information|company overview|about us|business overview"),
]


def classify(text, previous=None):
    if not text.strip():
        return "Scan review", "library"
    for line in [line.strip() for line in text.splitlines() if line.strip()][:12]:
        if len(line) > 125:
            continue
        for title, desk, pattern in RULES:
            if re.match(r"^(?:[\d.]+\s+)?(?:(?:group|consolidated|and|company|separate|the)\s+)*(" + pattern + r")\b", line, re.I):
                return title, desk
    return previous if previous and previous[1] != "library" else ("Unclassified", "library")


def patiently(action):
    """Windows refuses to replace or delete a file while the web server is reading it."""
    for wait in range(50):
        try:
            return action()
        except PermissionError:
            time.sleep(min(0.01 * (wait + 1), 0.1))
    return action()


def atomic(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    patiently(lambda: temp.replace(path))


def restart(job):
    """Carry out a requested retry. The marker goes last, so an interruption repeats the whole step."""
    marker = job / "retry.json"
    if not marker.exists():
        return
    wanted = json.loads(marker.read_text(encoding="utf-8"))
    meta = json.loads((job / "ready.json").read_text(encoding="utf-8"))
    for path in job.iterdir():
        if re.fullmatch(r"\d+\.(?:json|jpg|preview|tmp)", path.name):
            patiently(lambda: path.unlink(missing_ok=True))
    atomic(job / "ready.json", {**meta, "ocr": bool(meta["ocr"] or wanted["ocr"])})
    patiently(lambda: (job / "state.json").unlink(missing_ok=True))
    patiently(lambda: marker.unlink(missing_ok=True))


def original(job, digest):
    path = job / "original.pdf"
    if not path.exists():
        temp = job / "assembling"
        with temp.open("wb") as out:
            for part in sorted(job.glob("*.part")):
                with part.open("rb") as stream:
                    shutil.copyfileobj(stream, out)
        with temp.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError("Digest mismatch")
        temp.replace(path)
        for part in job.glob("*.part"):
            part.unlink()
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError("Changed file")
    return path


def process(job: Path, render=True):
    meta = json.loads((job / "ready.json").read_text(encoding="utf-8"))
    path = original(job, job.name)
    if path.stat().st_size != meta["bytes"] or path.stat().st_size > 256 * 1024**2:
        raise ValueError("Size mismatch")
    summary = {"state": "processing", "count": 0, "total": 0, "sections": [], "scans": [], "errors": []}
    state = job / "state.json"
    atomic(state, summary)
    previous = None
    with path.open("rb") as stream:
        reader = PdfReader(stream, strict=True)
        if reader.is_encrypted or not 0 < len(reader.pages) <= 5000:
            raise ValueError("Manual review required")
        summary["total"] = len(reader.pages)
        if render:
            import pypdfium2 as pdfium
            pdf = pdfium.PdfDocument(str(path))
        for i, page in enumerate(reader.pages, 1):
            target = job / f"{i}.json"
            if target.exists():
                item = json.loads(target.read_text(encoding="utf-8"))
            else:
                try:
                    text = clean(page.extract_text(extraction_mode="layout") or "")
                    method = "embedded"
                    if not text.strip() and meta["ocr"]:
                        text = scan_page(path, i - 1)
                        method = "ocr"
                    if len(text) > 250_000:
                        raise ValueError("Manual review required")
                    rows = []
                    for line in text.splitlines():
                        cells = re.split(r"\s{2,}", line.strip())
                        if len(cells) > 1 and any(re.search(r"\d", c) for c in cells[1:]):
                            rows.append(cells)
                    item = {"page": i, "text": text, "method": method if text.strip() else "scan", "rows": rows}
                except Exception as exc:
                    item = {"page": i, "text": "", "method": "failed", "error": type(exc).__name__, "rows": []}
                atomic(target, item)
            if render and not (job / f"{i}.jpg").exists():
                try:
                    view = pdf[i-1]
                    image = view.render(scale=1400/max(view.get_size())).to_pil().convert("RGB")
                    image.save(job / f"{i}.preview", format="JPEG", quality=82)
                    (job / f"{i}.preview").replace(job / f"{i}.jpg")
                    view.close()
                except Exception:
                    summary["errors"].append(i)
            if item["method"] == "scan":
                summary["scans"].append(i)
            if item["method"] == "failed":
                summary["errors"].append(i)
            section = classify(item["text"], previous)
            if previous != section:
                summary["sections"].append({"title": section[0], "desk": section[1], "first": i, "last": i})
            else:
                summary["sections"][-1]["last"] = i
            previous = section
            summary["count"] = i
            if i == 1 or i % 20 == 0:
                atomic(state, summary)
        if render:
            pdf.close()
    summary["state"] = "manual_review" if summary["scans"] or summary["errors"] else "pending"
    summary["finished"] = datetime.now(timezone.utc).isoformat()
    atomic(state, summary)
    return summary


def cycle(root):
    atomic(root / "worker.json", {"checked": int(time.time()), "ocr": bool(shutil.which("tesseract"))})
    for marker in sorted(root.glob("*/*/ready.json")):
        job = marker.parent
        if not re.fullmatch("[0-9a-f]{64}", job.name) or job.is_symlink() or job.parent.is_symlink():
            continue
        try:
            restart(job)
        except OSError:
            continue  # The marker is still there, so the next pass tries again.
        state = job / "state.json"
        if state.exists() and json.loads(state.read_text(encoding="utf-8"))["state"] != "processing":
            continue
        for attempt in range(2):
            try:
                with subprocess.Popen([sys.executable, "-m", "sfi_collectors.vault", "--job", str(job)],
                                      stderr=subprocess.DEVNULL) as child:
                    deadline = time.monotonic() + 7200
                    while child.poll() is None:
                        atomic(root / "worker.json", {"checked": int(time.time()), "ocr": bool(shutil.which("tesseract"))})
                        if time.monotonic() >= deadline:
                            child.kill()
                            break
                        try:
                            child.wait(timeout=10)
                        except subprocess.TimeoutExpired:
                            continue
                if child.returncode == 0:
                    break
            except OSError:
                pass
        else:
            atomic(state, {"state": "failed", "message": "Check file integrity, encryption and worker dependencies."})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", type=Path)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    root = Path(os.environ["SFI_VAULT_SPOOL"]).resolve(strict=True)
    if root == Path(root.anchor) or root == Path.cwd().resolve() or root.is_relative_to((Path.cwd() / "public").resolve()):
        raise ValueError("A dedicated private spool is required")
    if args.job:
        if args.job.resolve().parent.parent != root:
            raise ValueError("Outside spool")
        process(args.job)
    else:
        while True:
            cycle(root)
            if args.once:
                break
            time.sleep(10)
