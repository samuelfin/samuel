import json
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
            self.assertEqual(data["method"], "embedded")
            self.assertEqual(data["candidate_rows"][0]["cells"], ["Test row", "1,234"])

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
