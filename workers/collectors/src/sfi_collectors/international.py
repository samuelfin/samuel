"""Fixed public statistical series. No raw response, key or approval crosses the boundary."""
import calendar
import json
import os
import re
from datetime import date
from decimal import Decimal
from urllib.parse import urlencode

from .http import fetch
from .writer import CollectorWriter

SERIES = {"world_bank": "wb-nga-gdp-usd", "eia": "eia-us-crude-production"}
WDI = {
    "wb-nga-gdp-usd": ("NY.GDP.MKTP.CD", "current US$"),
    "wb-nga-growth": ("NY.GDP.MKTP.KD.ZG", "%"),
    "wb-nga-population": ("SP.POP.TOTL", "people"),
    "wb-nga-inflation": ("FP.CPI.TOTL.ZG", "%"),
    "wb-nga-unemployment": ("SL.UEM.TOTL.ZS", "%"),
    "wb-nga-percapita": ("NY.GDP.PCAP.CD", "current US$"),
}
WB = "https://api.worldbank.org/v2/country/NGA/indicator/{}?format=json&source=2&per_page=100"
EIA = "https://api.eia.gov/v2/seriesid/PET.MCRFPUS2.M"


def parse(provider: str, body: bytes, series: str = "wb-nga-gdp-usd") -> list[dict[str, str]]:
    payload = json.loads(body.decode("utf-8-sig"), parse_float=Decimal)
    if provider == "world_bank":
        code, unit = WDI[series]
        meta, rows = payload
        if str(meta["sourceid"]) != "2" or int(meta["pages"]) != 1 or int(meta["total"]) != len(rows):
            raise ValueError("Incomplete World Development Indicators response")
    elif provider == "eia":
        response = payload["response"]
        if response["frequency"] != "monthly" or payload.get("error"):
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
            if row["series"] != "MCRFPUS2" or row["units"] != "MBBL/D" or row["duoarea"] != "NUS":
                raise ValueError("Unexpected crude production series")
            period = row["period"]
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}", period):
                raise ValueError("Invalid month")
            year, month = map(int, period.split("-"))
            end = date(year, month, calendar.monthrange(year, month)[1])
            if row["value"] is None:
                continue
        value = str(row["value"])
        signed = provider == "world_bank" and series in ("wb-nga-growth", "wb-nga-inflation")
        if not re.fullmatch((r"-?" if signed else "") + r"[0-9]{1,20}(\.[0-9]{1,18})?", value):
            raise ValueError("Invalid decimal")
        if provider == "world_bank" and (
            (series == "wb-nga-population" and not value.isdigit())
            or (series == "wb-nga-unemployment" and Decimal(value) > 100)
        ):
            raise ValueError("Invalid World Bank units")
        if end >= date.today() or period in seen:
            raise ValueError("Unfinished or duplicate period")
        seen.add(period)
        results.append({"period": period, "value": value})
    if not results:
        raise ValueError("No usable observations")
    return sorted(results, key=lambda item: item["period"], reverse=True)[:12]


def collect_series(provider: str, trigger: str) -> dict:
    series = SERIES[provider]
    if os.getenv(f"SFI_{provider.upper()}_ENABLED") != "1":
        raise RuntimeError("International collector disabled")
    writer = CollectorWriter()
    if provider == "world_bank":
        results, failed = [], []
        for name, (code, _) in WDI.items():
            try:
                licence = writer.series_licence(name)
                response = fetch(WB.format(code), frozenset({"api.worldbank.org"}), max_bytes=1048576, redirects=0)
                results.append(writer.stage_series(name, licence, parse(provider, response.body, name), trigger))
            except Exception as exc:
                failed.append((name, type(exc).__name__))
        if failed:
            raise RuntimeError(f"World Bank series failures {failed}")
        return {"series": results, "inserted": sum(item["inserted"] for item in results),
                "received": sum(item["received"] for item in results)}
    licence = writer.series_licence(series)
    key = os.environ["EIA_API_KEY"].strip()
    if not key:
        raise RuntimeError("Missing EIA key")
    url = EIA + "?" + urlencode({
        "sort[0][column]": "period", "sort[0][direction]": "desc", "length": 12, "api_key": key,
    })
    response = fetch(url, frozenset({"api.eia.gov"}), max_bytes=1048576, redirects=0)
    return writer.stage_series(series, licence, parse(provider, response.body), trigger)
