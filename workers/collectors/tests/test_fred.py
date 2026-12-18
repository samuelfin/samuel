import json
import os
import unittest
from unittest.mock import patch

from sfi_collectors.cli import collect
from sfi_collectors.international import parse_fedfunds


class FredTests(unittest.TestCase):
    def setUp(self):
        self.rows = [{"date": f"2001-{i:02}-01", "value": "1.20"} for i in range(12, 0, -1)]
        self.payload = dict(units="lin", output_type=1, offset=0, sort_order="desc",
                            count=12, observations=self.rows)

    def parse(self):
        return parse_fedfunds(json.dumps(self.payload).encode())

    def test_missing_and_malformed(self):
        self.rows[0]["value"] = "."
        self.assertEqual(len(self.parse()), 11)
        self.assertEqual(self.parse()[0], {"period": "2001-11", "value": "1.20"})
        for item in [dict(value="NaN"), dict(value="1e9"), dict(date="2999-01-01"),
                     dict(date="2001-11-01"), dict(date="2001-12-02")]:
            self.rows[0] = dict(self.rows[1], **item)
            with self.assertRaises(ValueError):
                self.parse()
        self.rows.pop()
        with self.assertRaises(ValueError):
            self.parse()

    @patch.dict(os.environ, {}, clear=True)
    @patch("sfi_collectors.international.CollectorWriter")
    @patch("sfi_collectors.international.fetch")
    def test_licence_and_secret(self, fetch, writer):
        with self.assertRaises(RuntimeError):
            collect("fred", "manual")
        writer.assert_not_called()
        os.environ.update(SFI_FRED_ENABLED="1", FRED_API_KEY="x" * 32)
        writer.return_value.series_licence.side_effect = RuntimeError("disabled")
        with self.assertRaises(RuntimeError):
            collect("fred", "manual")
        fetch.assert_not_called()
        writer.return_value.series_licence.side_effect = None
        fetch.side_effect = Exception(os.environ["FRED_API_KEY"])
        with self.assertRaisesRegex(RuntimeError, "^FRED observation request or validation failed$"):
            collect("fred", "manual")
        writer.return_value.stage_series.assert_not_called()
        fetch.side_effect = None
        fetch.return_value.body = json.dumps(self.payload).encode()
        collect("fred", "manual")
        self.assertEqual(fetch.call_args.kwargs["redirects"], 0)
        self.assertNotIn(os.environ["FRED_API_KEY"], str(writer.mock_calls))
        self.assertEqual(writer.return_value.stage_series.call_args.args[2], self.parse())
