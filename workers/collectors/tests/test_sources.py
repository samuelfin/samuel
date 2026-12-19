"""Samuel Vault Stage E: per-source collector gates (rule 8, rule 11)."""
from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

from sfi_collectors import cli

BASE_ENV = {
    "SFI_COLLECTOR_RIGHTS_REFERENCE": "internal-rights-record",
    "OPEC_ROOT_URL": "https://www.opec.org/opec_web/en/publications/338.htm",
    "EIA_REPORTS_ROOT_URL": "https://www.eia.gov/outlooks/steo/",
    "COLLECTOR_DATABASE_URL": "postgresql://collector@db.example/sfi?sslmode=verify-full",
}


class SourceTableTests(unittest.TestCase):
    def test_new_sources_map_to_their_database_providers(self) -> None:
        self.assertEqual(cli.SOURCES["opec"][:2], ("opec", "opec.publications"))
        self.assertEqual(cli.SOURCES["eia_reports"][:2], ("eia", "eia.publications"))
        self.assertEqual(cli.SOURCES["opec"][5], "opec.org")
        self.assertEqual(cli.SOURCES["eia_reports"][5], "eia.gov")

    def test_report_names_do_not_collide_with_series_collectors(self) -> None:
        self.assertFalse(set(cli.SOURCES) & set(cli.SERIES))


class SourceGateTests(unittest.TestCase):
    @patch("sfi_collectors.cli.discover_documents")
    @patch("sfi_collectors.cli.CollectorWriter")
    def test_operator_switch_off_fetches_nothing(self, writer, discover) -> None:
        with patch.dict("os.environ", BASE_ENV, clear=True), self.assertRaises(RuntimeError):
            cli.collect("opec", "manual")
        writer.assert_not_called()
        discover.assert_not_called()

    @patch("sfi_collectors.cli.discover_documents")
    @patch("sfi_collectors.cli.CollectorWriter")
    def test_database_switch_off_fetches_nothing(self, writer, discover) -> None:
        writer.return_value.source_enabled.return_value = False
        env = {**BASE_ENV, "SFI_OPEC_REUSE_APPROVED": "1"}
        with patch.dict("os.environ", env, clear=True), self.assertRaises(RuntimeError):
            cli.collect("opec", "manual")
        writer.return_value.source_enabled.assert_called_once_with("opec")
        discover.assert_not_called()
        writer.return_value.record.assert_not_called()

    @patch("sfi_collectors.cli.PendingObjectStore")
    @patch("sfi_collectors.cli.extract_document", return_value={"kind": "text_extract", "pages": []})
    @patch("sfi_collectors.cli.discover_documents")
    @patch("sfi_collectors.cli.CollectorWriter")
    def test_enabled_source_submits_pending_candidates_under_its_provider(self, writer, discover, _extract, store) -> None:
        writer.return_value.source_enabled.return_value = True
        writer.return_value.existing_document_path.return_value = None
        writer.return_value.record.return_value = {"job_id": "job", "records_inserted": 1, "records_duplicate": 0}
        store.return_value.put.return_value = "collector-pending/" + "a" * 64
        discover.return_value = [("https://www.eia.gov/outlooks/steo/steo.pdf", "STEO", b"%PDF-1.7 fixture", "application/pdf")]
        env = {**BASE_ENV, "SFI_EIA_REPORTS_APPROVED": "1"}
        with patch.dict("os.environ", env, clear=True):
            result = cli.collect("eia_reports", "manual")
        self.assertEqual(result["records_inserted"], 1)
        discover.assert_called_once_with(BASE_ENV["EIA_REPORTS_ROOT_URL"], frozenset({"eia.gov"}))
        provider, dataset, items, trigger = writer.return_value.record.call_args.args
        self.assertEqual((provider, dataset, trigger), ("eia", "eia.publications", "manual"))
        self.assertEqual(items[0]["document"]["kind"], "statistical_release")
        self.assertNotIn("review_status", items[0])

    @patch("sfi_collectors.cli.discover_documents")
    @patch("sfi_collectors.cli.CollectorWriter")
    def test_switched_off_source_writes_no_failure_row(self, writer, discover) -> None:
        writer.return_value.source_enabled.return_value = False
        env = {**BASE_ENV, "SFI_OPEC_REUSE_APPROVED": "1"}
        with patch.dict("os.environ", env, clear=True), patch("sys.argv", ["sfi-collect", "opec"]):
            with self.assertRaises(SystemExit) as stopped:
                cli.main()
        self.assertEqual(stopped.exception.code, 2)
        writer.return_value.record_failure.assert_not_called()
        discover.assert_not_called()

    def test_writer_reports_disabled_when_database_returns_null(self) -> None:
        from sfi_collectors.writer import CollectorWriter

        cursor = MagicMock()
        cursor.fetchone.return_value = (None,)
        connection = MagicMock()
        connection.__enter__.return_value.cursor.return_value.__enter__.return_value = cursor
        with patch("psycopg.connect", return_value=connection):
            self.assertFalse(CollectorWriter(BASE_ENV["COLLECTOR_DATABASE_URL"]).source_enabled("opec"))


if __name__ == "__main__":
    unittest.main()
