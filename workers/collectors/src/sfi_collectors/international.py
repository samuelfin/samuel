"""Fixed public statistical series. No raw response, key or approval crosses the boundary."""
import calendar
import json
import os
import re
from datetime import date
from decimal import Decimal
from urllib.parse import urlencode

from .http import fetch
from .writer import CollectorWriter, UnlicensedSeries

SERIES = {"fred": "fred-us-fedfunds", "world_bank": "wb-nga-gdp-usd", "eia": "eia-us-crude-production"}
WDI = {
    "wb-nga-gdp-usd": ("NY.GDP.MKTP.CD", "current US$"),
    "wb-nga-growth": ("NY.GDP.MKTP.KD.ZG", "%"),
    "wb-nga-population": ("SP.POP.TOTL", "people"),
    "wb-nga-inflation": ("FP.CPI.TOTL.ZG", "%"),
    "wb-nga-unemployment": ("SL.UEM.TOTL.ZS", "%"),
    "wb-nga-percapita": ("NY.GDP.PCAP.CD", "current US$"),
    "wb-nga-oil-rents": ("NY.GDP.PETR.RT.ZS", "%"),
    "wb-nga-broad-money": ("FM.LBL.BMNY.GD.ZS", "%"),
    "wb-nga-lending-rate": ("FR.INR.LEND", "%"),
    "wb-nga-real-interest": ("FR.INR.RINR", "%"),
    "wb-nga-deflator": ("NY.GDP.DEFL.KD.ZG", "%"),
    "wb-nga-remittances": ("BX.TRF.PWKR.CD.DT", "current US$"),
    "wb-nga-fdi": ("BX.KLT.DINV.CD.WD", "current US$"),
    "wb-nga-reserves": ("FI.RES.TOTL.CD", "current US$"),
    "wb-nga-fx-rate": ("PA.NUS.FCRF", "LCU per US$"),
    "wb-nga-agriculture": ("NV.AGR.TOTL.ZS", "%"),
    "wb-nga-manufacturing": ("NV.IND.MANF.ZS", "%"),
    "wb-nga-urban": ("SP.URB.TOTL.IN.ZS", "%"),
}
# Series whose reported value may be negative (rates of change and net flows).
SIGNED = {"wb-nga-growth", "wb-nga-inflation", "wb-nga-real-interest", "wb-nga-deflator", "wb-nga-fdi"}
# Shares that cannot exceed 100 percent.
SHARES = {"wb-nga-unemployment", "wb-nga-urban", "wb-nga-agriculture", "wb-nga-manufacturing", "wb-nga-oil-rents"}
WB = "https://api.worldbank.org/v2/country/NGA/indicator/{}?format=json&source=2&per_page=100"
EIA = "https://api.eia.gov/v2/seriesid/PET.MCRFPUS2.M"
NIGERIA = {
    "eia-nga-production": ("57", "1", "monthly"),
    "eia-nga-consumption": ("5", "2", "annual"),
}


def parse(provider: str, body: bytes, series: str = "wb-nga-gdp-usd") -> list[dict[str, str]]:
    payload = json.loads(body.decode("utf-8-sig"), parse_float=Decimal)
    if provider == "world_bank":
        code, unit = WDI[series]
        meta, rows = payload
        if str(meta["sourceid"]) != "2" or int(meta["pages"]) != 1 or int(meta["total"]) != len(rows):
            raise ValueError("Incomplete World Development Indicators response")
    elif provider == "eia":
        response = payload["response"]
        frequency = NIGERIA[series][2] if series in NIGERIA else "monthly"
        if response["frequency"] != frequency or payload.get("error"):
            raise ValueError("Unexpected EIA response")
        rows = response["data"]
        # The legacy-ID translator may supply the whole series instead of a page.
        total = int(response["total"])
        if len(rows) not in (min(12, total), total):
            raise ValueError("Incomplete EIA window")
        if len(rows) < total and rows != sorted(rows, key=lambda r: r["period"], reverse=True):
            raise ValueError("Expected latest periods first")
    else:
        raise ValueError("Unknown provider")

    results = []
    seen = set()
    for row in rows:
        if provider == "world_bank":
            if (row["indicator"]["id"] != code or row["countryiso3code"] != "NGA"
                    or row["unit"] not in ("", unit)):
                raise ValueError("Unexpected World Bank series")
            if row["obs_status"] or row["value"] is None:
                continue
            period = row["date"]
            if not re.fullmatch(r"[0-9]{4}", period):
                raise ValueError("Invalid year")
            end = date(int(period), 12, 31)
        else:
            if series in NIGERIA:
                product, activity, _ = NIGERIA[series]
                if (row["countryRegionId"] != "NGA" or row["countryRegionTypeId"] != "c"
                        or row["productId"] != product or row["activityId"] != activity or row["unit"] != "TBPD"):
                    raise ValueError("Unexpected Nigeria energy series")
                if row["dataFlagId"] is not None:
                    continue
            elif row["series"] != "MCRFPUS2" or row["units"] != "MBBL/D" or row["duoarea"] != "NUS":
                raise ValueError("Unexpected crude production series")
            period = row["period"]
            if frequency == "annual":
                if not re.fullmatch(r"[0-9]{4}", period):
                    raise ValueError("Invalid year")
                end = date(int(period), 12, 31)
            elif not re.fullmatch(r"[0-9]{4}-[0-9]{2}", period):
                raise ValueError("Invalid month")
            else:
                year, month = map(int, period.split("-"))
                end = date(year, month, calendar.monthrange(year, month)[1])
            if row["value"] is None:
                continue
        value = str(row["value"])
        signed = provider == "world_bank" and series in SIGNED
        if not re.fullmatch((r"-?" if signed else "") + r"[0-9]{1,20}(\.[0-9]{1,18})?", value):
            raise ValueError("Invalid decimal")
        if provider == "world_bank" and (
            (series == "wb-nga-population" and not value.isdigit())
            or (series in SHARES and Decimal(value) > 100)
        ):
            raise ValueError("Invalid World Bank units")
        if end >= date.today() or period in seen:
            raise ValueError("Unfinished or duplicate period")
        seen.add(period)
        results.append({"period": period, "value": value})
    if not results:
        raise ValueError("No usable observations")
    return sorted(results, key=lambda item: item["period"], reverse=True)[:12]


def parse_fedfunds(body: bytes) -> list[dict[str, str]]:
    """Monthly FEDFUNDS levels. Observation dates identify months, not releases."""
    payload = json.loads(body)
    rows = payload["observations"]
    if (payload.get("error_code") or payload["units"] != "lin" or payload["output_type"] != 1
            or payload["sort_order"] != "desc" or payload["offset"] != 0
            or len(rows) != 12 or payload["count"] < len(rows)):
        raise ValueError("Incomplete or transformed FEDFUNDS response")
    result = []
    previous = date.today().replace(day=1)
    for row in rows:
        start = date.fromisoformat(row["date"])
        if start.day != 1 or start >= previous or start.isoformat() != row["date"]:
            raise ValueError("Invalid or repeated FEDFUNDS period")
        previous = start
        value = row["value"]
        if value == ".":
            continue
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,2}([.][0-9]{1,8})?", value):
            raise ValueError("Invalid FEDFUNDS level")
        result.append({"period": start.isoformat()[:7], "value": value})
    if not result:
        raise ValueError("No usable FEDFUNDS observations")
    return result


def collect_series(provider: str, trigger: str) -> dict:
    series = SERIES[provider]
    if os.getenv(f"SFI_{provider.upper()}_ENABLED") != "1":
        raise RuntimeError("International collector disabled")
    writer = CollectorWriter()
    if provider == "world_bank":
        # A series without its own active licence is skipped before any request:
        # adding a series in a migration does not make the daily job fail.
        results, failed, unlicensed = [], [], []
        for name, (code, _) in WDI.items():
            try:
                licence = writer.series_licence(name)
            except UnlicensedSeries:
                unlicensed.append(name)
                continue
            except Exception as exc:
                failed.append((name, type(exc).__name__))
                continue
            try:
                response = fetch(WB.format(code), frozenset({"api.worldbank.org"}), max_bytes=1048576, redirects=0)
                results.append(writer.stage_series(name, licence, parse(provider, response.body, name), trigger))
            except Exception as exc:
                failed.append((name, type(exc).__name__))
        if failed or not results:
            raise RuntimeError(f"World Bank series failures {failed}, unlicensed {len(unlicensed)}")
        return {"series": results, "inserted": sum(item["inserted"] for item in results),
                "received": sum(item["received"] for item in results), "unlicensed": unlicensed}
    if provider == "fred":
        licence = writer.series_licence(series)
        key = os.getenv("FRED_API_KEY", "").strip()
        if not re.fullmatch("[a-z0-9]{32}", key):
            raise RuntimeError("Missing or invalid FRED credential")
        params = {"series_id": "FEDFUNDS", "file_type": "json", "sort_order": "desc",
                  "limit": "12", "units": "lin", "output_type": "1", "api_key": key}
        try:
            response = fetch("https://api.stlouisfed.org/fred/series/observations?" + urlencode(params),
                             frozenset({"api.stlouisfed.org"}), max_bytes=65536, redirects=0)
            rows = parse_fedfunds(response.body)
        except Exception:
            raise RuntimeError("FRED observation request or validation failed") from None
        return writer.stage_series(series, licence, rows, trigger)
    key = os.getenv("EIA_API_KEY", "").strip()
    if not key:
        raise RuntimeError("Missing EIA key")
    results, failed = [], []
    for name in (series, *NIGERIA):
        try:
            licence = writer.series_licence(name)
            endpoint = EIA
            params = {"sort[0][column]": "period", "sort[0][direction]": "desc", "length": "12", "api_key": key}
            if name in NIGERIA:
                product, activity, frequency = NIGERIA[name]
                endpoint = "https://api.eia.gov/v2/international/data/"
                params.update({"frequency": frequency, "data[]": "value", "facets[productId][]": product,
                               "facets[activityId][]": activity, "facets[countryRegionId][]": "NGA",
                               "facets[unit][]": "TBPD"})
            # EIA's firewall refuses the collector's own User-Agent; send urllib's default.
            response = fetch(endpoint + "?" + urlencode(params), frozenset({"api.eia.gov"}),
                             max_bytes=1048576, redirects=0, user_agent=None)
            results.append(writer.stage_series(name, licence, parse(provider, response.body, name), trigger))
        except Exception as exc:
            failed.append((name, type(exc).__name__))
    if failed:
        raise RuntimeError(f"EIA series failures {failed}")
    return {"series": results, "inserted": sum(item["inserted"] for item in results),
            "received": sum(item["received"] for item in results)}
