import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from sfi_collectors.pdf_batch import batch, packet


class BatchTest(unittest.TestCase):
    def test_digital_pdf_keeps_reported_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            writer = PdfWriter()
            page = writer.add_blank_page(width=600, height=800)
            font = DictionaryObject({
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Courier"),
            })
            page[NameObject("/Resources")] = DictionaryObject({
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
            })
            stream = DecodedStreamObject()
            stream.set_data(b"BT /F1 12 Tf 40 720 Td (Test row) Tj 180 0 Td (1,234) Tj ET")
            page[NameObject("/Contents")] = stream
            path = Path(tmp) / "digital.pdf"
            writer.write(path)
            data = packet(path)["pages"][0]
            from sfi_collectors.vault import process
            import hashlib
            job = Path(tmp) / hashlib.sha256(path.read_bytes()).hexdigest()
            job.mkdir()
            (job / "ready.json").write_text(json.dumps({"bytes": path.stat().st_size, "ocr": False}))
            (job / "000.part").write_bytes(path.read_bytes())
            render = bool(importlib.util.find_spec("pypdfium2") and importlib.util.find_spec("PIL"))
            self.assertEqual(process(job, render=render)["state"], "pending")
            if render:
                self.assertTrue((job / "1.jpg").read_bytes().startswith(b"\xff\xd8"))
            self.assertEqual(json.loads((job / "1.json").read_text())["rows"], [["Test row", "1,234"]])
            self.assertEqual(data["method"], "embedded")
            self.assertEqual(data["candidate_rows"][0]["cells"], ["Test row", "1,234"])

    @unittest.skipUnless(shutil.which("tesseract") and importlib.util.find_spec("pypdfium2")
                         and importlib.util.find_spec("PIL"), "OCR is not installed")
    def test_scanned_table_keeps_reported_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            writer = PdfWriter()
            page = writer.add_blank_page(width=600, height=800)
            font = DictionaryObject({
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            })
            page[NameObject("/Resources")] = DictionaryObject({
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
            })
            stream = DecodedStreamObject()
            stream.set_data(b"BT /F1 12 Tf 40 720 Td (Total deposits) Tj 260 0 Td (1,234,567) Tj "
                            b"150 0 Td (7,654,321) Tj ET")
            page[NameObject("/Contents")] = writer._add_object(stream)
            path = Path(tmp) / "scan.pdf"
            writer.write(path)
            with patch("pypdf._page.PageObject.extract_text", return_value=""):
                data = packet(path, True)["pages"][0]
            self.assertEqual(data["method"], "ocr")
            self.assertEqual([row["cells"] for row in data["candidate_rows"]],
                             [["Total deposits", "1,234,567", "7,654,321"]])

    def test_interrupted_write_is_not_reported_as_extracted(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, output = Path(tmp), Path(tmp) / "out"
            writer = PdfWriter()
            writer.add_blank_page(width=100, height=100)
            writer.write(root / "a.pdf")
            real = Path.write_text

            def full(path, *args, **kwargs):
                real(path, "", encoding="utf-8")
                raise OSError("No space left")
            with patch.object(Path, "write_text", full):
                self.assertEqual(batch(root, output), 1)
            self.assertEqual(list(output.iterdir()), [])
            # An empty packet left by an earlier version is replaced, not trusted.
            digest = packet(root / "a.pdf")["sha256"]
            (output / (digest + ".json")).write_bytes(b"")
            with patch("pypdf._page.PageObject.extract_text", return_value="Total \ud835   1,234"):
                self.assertEqual(batch(root, output), 0)
            saved = json.loads((output / (digest + ".json")).read_text(encoding="utf-8"))
            self.assertEqual(saved["pages"][0]["text"], "Total \ufffd   1,234")

    def test_bad_file_does_not_hide_later_pages_or_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output = root / "out"
            (root / "bad.pdf").write_bytes(b"invalid")
            writer = PdfWriter()
            for _ in range(101):
                writer.add_blank_page(width=100, height=100)
            path = root / "scan.pdf"
            writer.write(path)
            self.assertEqual(batch(root, output), 1)
            target, = output.glob("*.json")
            data = json.loads(target.read_text())
            self.assertEqual(data["status"], "pending")
            self.assertEqual(data["pages"][-1]["page"], 101)
            self.assertEqual(data["pages"][0]["method"], "needs_scan_review")
            with patch("sfi_collectors.pdf_batch.scan_page", return_value="Test    (123)   456"):
                row = packet(path, True)["pages"][0]["candidate_rows"][0]
                self.assertEqual(row["cells"], ["Test", "(123)", "456"])
            batch(root, output)
            self.assertEqual(json.loads(target.read_text()), data)
            writer.encrypt("test")
            writer.write(path)
            with self.assertRaises(ValueError):
                packet(path)
