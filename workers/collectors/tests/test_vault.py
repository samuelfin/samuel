import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pypdf import PdfWriter
from sfi_collectors import schedule, vault


class ProcessingTests(unittest.TestCase):
    def test_routes_and_continuations(self):
        section = vault.classify("Consolidated statement of cash flows")
        self.assertEqual(section, ("Cash flows", "financials"))
        self.assertEqual(vault.classify("continued", section), section)
        self.assertEqual(vault.classify("", section)[1], "library")
        self.assertEqual(vault.classify("Board of Directors")[1], "people")
        self.assertEqual(vault.classify("Monetary policy")[1], "economy")
        self.assertEqual(vault.classify("Dividend announcement")[1], "actions")

    def test_thousand_pages_recovery_and_digest(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "fixture.pdf"
            writer = PdfWriter()
            for _ in range(1000):
                writer.add_blank_page(width=200, height=200)
            writer.write(path)
            data = path.read_bytes()
            job = Path(temp) / hashlib.sha256(data).hexdigest()
            job.mkdir()
            (job / "ready.json").write_text(json.dumps({"bytes": len(data), "ocr": False}))
            (job / "000.part").write_bytes(data[:100])
            (job / "001.part").write_bytes(data[100:])
            result = vault.process(job, render=False)
            self.assertEqual(result["sections"][0]["last"], 1000)
            self.assertEqual(result["count"], 1000)
            self.assertEqual(result["state"], "manual_review")
            checkpoint = (job / "1.json").stat().st_mtime_ns
            (job / "1000.json").unlink()
            self.assertEqual(vault.process(job, render=False)["count"], 1000)
            self.assertTrue((job / "1000.json").exists())
            self.assertEqual(checkpoint, (job / "1.json").stat().st_mtime_ns)
            (job / "original.pdf").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                vault.process(job, render=False)

    def _job(self, root, pages=2):
        writer = PdfWriter()
        for _ in range(pages):
            writer.add_blank_page(width=200, height=200)
        writer.write(root / "fixture.pdf")
        data = (root / "fixture.pdf").read_bytes()
        job = root / "user" / hashlib.sha256(data).hexdigest()
        job.mkdir(parents=True)
        (job / "ready.json").write_text(json.dumps({"name": "x.pdf", "bytes": len(data), "ocr": False}))
        (job / "000.part").write_bytes(data)
        return job

    def test_status_file_replacement_waits_for_a_reader(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "worker.json"
            real, calls = Path.replace, []

            def busy(source, target):
                calls.append(target)
                if len(calls) < 4:
                    raise PermissionError("in use")
                return real(source, target)
            with patch.object(Path, "replace", busy), patch("sfi_collectors.vault.time.sleep"):
                vault.atomic(path, {"checked": 1})
            self.assertEqual(json.loads(path.read_text()), {"checked": 1})
            with patch.object(Path, "replace", side_effect=PermissionError), patch("sfi_collectors.vault.time.sleep"):
                with self.assertRaises(PermissionError):
                    vault.atomic(path, {"checked": 2})

    def test_malformed_character_does_not_stop_the_document(self):
        with tempfile.TemporaryDirectory() as temp:
            job = self._job(Path(temp))
            with patch("pypdf._page.PageObject.extract_text", return_value="Total \ud835   1,234 \ud835\udc00"):
                self.assertEqual(vault.process(job, render=False)["count"], 2)
            page = json.loads((job / "2.json").read_text(encoding="utf-8"))
            self.assertEqual(page["text"], "Total \ufffd   1,234 \U0001d400")

    def test_requested_retry_keeps_the_original_and_reruns_every_page(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            job = self._job(root)
            self.assertEqual(vault.process(job, render=False)["state"], "manual_review")
            (job / "1.jpg").write_bytes(b"old")
            (job / "reviews").mkdir()
            (job / "reviews" / "1.json").write_text("{}")
            original = (job / "original.pdf").read_bytes()
            (job / "retry.json").write_text(json.dumps({"ocr": True}))

            class Child:
                returncode = 0

                def __init__(self, *args, **kwargs):
                    with patch("sfi_collectors.vault.scan_page", return_value="Scanned    12"):
                        vault.process(job, render=False)

                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

                def poll(self):
                    return 0
            with patch("sfi_collectors.vault.subprocess.Popen", Child):
                vault.cycle(root)
            self.assertFalse((job / "retry.json").exists())
            self.assertFalse((job / "1.jpg").exists())
            self.assertTrue((job / "reviews" / "1.json").exists())
            self.assertEqual((job / "original.pdf").read_bytes(), original)
            self.assertEqual(json.loads((job / "ready.json").read_text())["name"], "x.pdf")
            self.assertEqual(json.loads((job / "1.json").read_text())["method"], "ocr")
            self.assertEqual(json.loads((job / "state.json").read_text())["state"], "pending")

    @patch.dict("os.environ", {}, clear=True)
    def test_no_default_collection(self):
        self.assertEqual(schedule.intervals(), {})
        self.assertEqual(schedule.run_one("cbn"), {"state": "disabled"})
        with patch.dict("os.environ", {"SFI_INTERVAL_NBS": "60"}):
            with self.assertRaises(ValueError):
                schedule.intervals()
        with patch.dict("os.environ", {"SFI_INTERVAL_CBN": "300"}):
            self.assertEqual(schedule.intervals(), {"cbn": 300})
