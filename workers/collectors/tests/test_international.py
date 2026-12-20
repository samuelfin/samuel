import json
import os
import unittest
from unittest.mock import patch

from sfi_collectors.cli import collect
from sfi_collectors.international import parse

# Synthetic sentinels exercise the transport contract only.
WB = {"indicator": {"id": "NY.GDP.MKTP.CD"}, "countryiso3code": "NGA", "unit": "",
      "obs_status": "", "date": "2000", "value": "1.00000000000000001"}
EIA = {"series": "MCRFPUS2", "units": "MBBL/D", "duoarea": "NUS", "period": "2000-02", "value": "1"}


def encode(*rows):
    return json.dumps({"response": {"frequency": "monthly", "data": rows, "total": len(rows)}}).encode()


class InternationalTests(unittest.TestCase):
    def test_wdi_units_and_signed_rates(self):
        def check(name, code, value):
            body = json.dumps([{"sourceid": "2", "pages": 1, "total": 1},
                               [dict(WB, indicator={"id": code}, value=value)]]).encode()
            return parse("world_bank", body, "wb-nga-" + name)
        for name, code in [("growth","NY.GDP.MKTP.KD.ZG"),("inflation","FP.CPI.TOTL.ZG")]:
            self.assertEqual(check(name, code, "-1.2")[0]["value"], "-1.2")
        for args in [("population","SP.POP.TOTL","-1"), ("population","SP.POP.TOTL","1.2"),
                     ("unemployment","SL.UEM.TOTL.ZS","101"), ("growth","NY.GDP.PCAP.CD","3")]:
            with self.assertRaises(ValueError):
                check(*args)

    def test_added_wdi_series_signs_and_shares(self):
        def check(name, code, value):
            body = json.dumps([{"sourceid": "2", "pages": 1, "total": 1},
                               [dict(WB, indicator={"id": code}, value=value)]]).encode()
            return parse("world_bank", body, name)
        for name, code in [("wb-nga-fdi", "BX.KLT.DINV.CD.WD"), ("wb-nga-deflator", "NY.GDP.DEFL.KD.ZG"),
                           ("wb-nga-real-interest", "FR.INR.RINR")]:
            self.assertEqual(check(name, code, "-3.5")[0]["value"], "-3.5")
        self.assertEqual(check("wb-nga-fx-rate", "PA.NUS.FCRF", "1518.38")[0]["value"], "1518.38")
        for args in [("wb-nga-reserves", "FI.RES.TOTL.CD", "-1"), ("wb-nga-urban", "SP.URB.TOTL.IN.ZS", "100.5"),
                     ("wb-nga-oil-rents", "NY.GDP.PETR.RT.ZS", "-0.1"), ("wb-nga-lending-rate", "FR.INR.RINR", "5")]:
            with self.assertRaises(ValueError):
                check(*args)

    @patch.dict(os.environ, {"SFI_WORLD_BANK_ENABLED": "1"})
    @patch("sfi_collectors.international.fetch")
    @patch("sfi_collectors.international.CollectorWriter")
    def test_unlicensed_series_are_skipped_without_requests(self, writer, fetch):
        from types import SimpleNamespace
        from sfi_collectors.international import WDI
        from sfi_collectors.writer import UnlicensedSeries

        def licence(name):
            if name != "wb-nga-gdp-usd":
                raise UnlicensedSeries()
            return "licence"
        writer.return_value.series_licence.side_effect = licence
        writer.return_value.stage_series.return_value = {"received": 1, "inserted": 1}
        fetch.return_value = SimpleNamespace(body=json.dumps([{"sourceid": "2", "pages": 1, "total": 1}, [WB]]).encode())
        result = collect("world_bank", "manual")
        self.assertEqual(fetch.call_count, 1)
        self.assertIn("NY.GDP.MKTP.CD", fetch.call_args.args[0])
        self.assertEqual(len(result["unlicensed"]), len(WDI) - 1)

    def test_world_bank_identity_and_missing(self):
        def decode(*rows):
            body = json.dumps([{"sourceid": "2", "pages": 1, "total": len(rows)}, rows])
            return parse("world_bank", body.replace('"1.00000000000000001"', '1.00000000000000001').encode())
        self.assertEqual(decode(WB, dict(WB, value=None), dict(WB, obs_status="F")),
                         [{"period": "2000", "value": WB["value"]}])
        for change in ({"countryiso3code": "XXX"}, {"date": "2999"}, {"unit": "percent"},
                       {"indicator": {"id": "other"}}, {"value": "NaN"}):
            with self.assertRaises(ValueError):
                decode(dict(WB, **change))

    def test_eia_series_and_scale(self):
        self.assertEqual(parse("eia", encode(EIA)), [{"period": "2000-02", "value": "1"}])
        for change in ({"units": "MBBL"}, {"duoarea": "other"}, {"series": "MCRFPUS1"},
                       {"period": "2000-13"}, {"value": "NA"}, {"value": None}):
            with self.assertRaises(ValueError):
                parse("eia", encode(dict(EIA, **change)))
        with self.assertRaises(ValueError):
            parse("eia", encode(EIA, EIA))

    @patch.dict(os.environ, {}, clear=True)
    @patch("sfi_collectors.international.fetch")
    @patch("sfi_collectors.international.CollectorWriter")
    def test_disabled_or_unlicensed_makes_no_request(self, writer, fetch):
        for source in ("eia", "world_bank"):
            with self.assertRaises(RuntimeError):
                collect(source, "manual")
            os.environ[f"SFI_{source.upper()}_ENABLED"] = "1"
            os.environ["EIA_API_KEY"] = "private-sentinel"
            writer.return_value.series_licence.side_effect = RuntimeError()
            with self.assertRaises(RuntimeError):
                collect(source, "manual")
        fetch.assert_not_called()

    def test_nigeria_rejects_wrong_geography_product_flow_unit_and_flags(self):
        row = dict(period="2000-01", countryRegionId="NGA", countryRegionTypeId="c", productId="57",
                   activityId="1", unit="TBPD", dataFlagId=None, value="1.23456789012345")
        for change in ({"countryRegionId":"USA"}, {"countryRegionTypeId":"r"}, {"productId":"7"},
                       {"activityId":"6"}, {"unit":"BB"}, {"dataFlagId":"F"}, {"value":"-1"}):
            with self.assertRaises(ValueError):
                parse("eia", encode(dict(row, **change)), "eia-nga-production")
        with self.assertRaises(ValueError):
            parse("eia", encode(row), "eia-nga-consumption")

    @patch.dict(os.environ, {"SFI_EIA_ENABLED": "1", "EIA_API_KEY": "private-sentinel"})
    @patch("sfi_collectors.international.fetch")
    @patch("sfi_collectors.international.CollectorWriter")
    def test_no_key_in_staging(self, writer, fetch):
        from types import SimpleNamespace
        row = dict(period="2000-01", countryRegionId="NGA", countryRegionTypeId="c", productId="57",
                   activityId="1", unit="TBPD", dataFlagId=None, value="1.23456789012345")
        annual = dict(row, productId="5", activityId="2", period="2000")
        fetch.side_effect = [SimpleNamespace(body=data) for data in (
            encode(EIA), encode(row), encode(annual).replace(b'monthly', b'annual'))]
        writer.return_value.stage_series.return_value = {"received":1,"inserted":1}
        collect("eia", "manual")
        self.assertEqual(fetch.call_args.kwargs["redirects"], 0)
        # EIA's firewall answers 403 to the collector's own User-Agent (2026-12-21).
        self.assertTrue(all(call.kwargs["user_agent"] is None for call in fetch.call_args_list))
        calls = writer.return_value.stage_series.call_args_list
        self.assertNotIn("private-sentinel", str(calls))
        self.assertEqual([call.args[0] for call in calls],
                         ["eia-us-crude-production","eia-nga-production","eia-nga-consumption"])
        self.assertEqual(calls[1].args[2][0]["value"], row["value"])
