"""Start in standby until an operator completes the Windows handover."""
import os
from pathlib import Path
import time
import socket
import ssl
import json


def check_routes():
    """Only establish connections. Never send credentials or request figures."""
    for label, host, port in (
        ("world_bank", "api.worldbank.org", 443),
        ("eia", "api.eia.gov", 443),
        ("fred", "api.stlouisfed.org", 443),
        ("supabase", "aws-0-eu-west-1.pooler.supabase.com", 5432),
    ):
        try:
            with socket.create_connection((host, port), timeout=8) as conn:
                if port == 443:
                    with ssl.create_default_context().wrap_socket(conn, server_hostname=host):
                        result = "tls_ok"
                else:
                    result = "tcp_ok"
        except (OSError, ValueError) as exc:
            result = type(exc).__name__
        print(json.dumps({"route": label, "result": result}), flush=True)


def standby():
    print("Standby. Automatic collection disabled.", flush=True)
    while True:
        time.sleep(300)


def verify_feeds():
    """Exercise the existing licensed adapters without staging or logging values."""
    from unittest.mock import patch
    from sfi_collectors import international
    from sfi_collectors.writer import CollectorWriter

    class PreviewWriter:
        def series_licence(self, series):
            return CollectorWriter().series_licence(series)

        def stage_series(self, series, licence, rows, trigger):
            if not rows:
                raise ValueError("Empty feed")
            return {"series": series, "received": len(rows), "inserted": 0}

    # This dedicated process can only run one preview, then waits for redeployment.
    with patch.object(international, "CollectorWriter", PreviewWriter):
        for provider in ("world_bank", "eia", "fred"):
            try:
                result = international.collect_series(provider, "manual")
                info = {"validated": result["received"], "unlicensed": len(result.get("unlicensed", []))}
            except Exception as exc:
                info = {"error": type(exc).__name__}
            print(json.dumps({"preview": provider, **info}), flush=True)


def main():
    active = os.getenv("SFI_CLOUD_ACTIVE") == "1"
    preview = os.getenv("SFI_VERIFY_FEEDS") == "1"
    if active and preview:
        raise SystemExit("Disable preview before activating scheduled collection.")
    if not active:
        check_routes()
        if not preview:
            return standby()
    state = Path("/data")
    if active and (os.getenv("RAILWAY_VOLUME_MOUNT_PATH") != str(state) or not state.is_dir()):
        raise SystemExit("Mount a persistent Railway volume at /data.")
    for name in ("COLLECTOR_DATABASE_URL", "EIA_API_KEY", "FRED_API_KEY", "SUPABASE_CA_PEM"):
        if not os.getenv(name, "").strip():
            raise SystemExit(f"Missing setting {name}")
    from urllib.parse import parse_qsl, urlencode, urlsplit
    try:
        pem = os.environ.pop("SUPABASE_CA_PEM").strip() + "\n"
        ssl.create_default_context(cadata=pem)
        cert = Path("/tmp/sfi-db-ca.pem")
        cert.write_text(pem, encoding="ascii")
        url = urlsplit(os.environ["COLLECTOR_DATABASE_URL"])
        if (url.scheme not in ("postgres", "postgresql") or not url.hostname
                or url.hostname != "aws-0-eu-west-1.pooler.supabase.com"
                or url.port not in (None, 5432)
                or url.username != "sfi_wdi_worker.hwvzpsgusxnbdgcffgcw"):
            raise ValueError()
        query = dict(parse_qsl(url.query))
        if set(query) - {"sslmode", "sslrootcert", "connect_timeout"}:
            raise ValueError()
        query.update(sslmode="verify-full", sslrootcert=str(cert))
        os.environ["COLLECTOR_DATABASE_URL"] = url._replace(query=urlencode(query)).geturl()
    except Exception:
        raise SystemExit("Check the restricted worker connection and CA certificate.") from None
    if preview:
        verify_feeds()
        return standby()
    os.execvp("python", ["python", "-m", "sfi_collectors.auto_refresh",
                         "--loop", "--state", str(state)])


if __name__ == "__main__":
    main()
