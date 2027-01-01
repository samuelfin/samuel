"""Start in standby until an operator completes the Windows handover."""
import os
from pathlib import Path
import time


def main():
    if os.getenv("SFI_CLOUD_ACTIVE") != "1":
        print("Standby. No API requests or database writes.", flush=True)
        while True:
            time.sleep(300)
    state = Path("/data")
    if os.getenv("RAILWAY_VOLUME_MOUNT_PATH") != str(state) or not state.is_dir():
        raise SystemExit("Mount a persistent Railway volume at /data.")
    for name in ("COLLECTOR_DATABASE_URL", "EIA_API_KEY", "FRED_API_KEY", "SUPABASE_CA_PEM"):
        if not os.getenv(name, "").strip():
            raise SystemExit(f"Missing setting {name}")
    import ssl
    from urllib.parse import parse_qsl, urlencode, urlsplit
    try:
        pem = os.environ.pop("SUPABASE_CA_PEM").strip() + "\n"
        ssl.create_default_context(cadata=pem)
        cert = Path("/tmp/sfi-db-ca.pem")
        cert.write_text(pem, encoding="ascii")
        url = urlsplit(os.environ["COLLECTOR_DATABASE_URL"])
        if (url.scheme not in ("postgres", "postgresql") or not url.hostname
                or not url.hostname.endswith(".pooler.supabase.com")
                or (url.username or "").split(".")[0] != "sfi_wdi_worker"):
            raise ValueError()
        query = dict(parse_qsl(url.query))
        if set(query) - {"sslmode", "sslrootcert", "connect_timeout"}:
            raise ValueError()
        query.update(sslmode="verify-full", sslrootcert=str(cert))
        os.environ["COLLECTOR_DATABASE_URL"] = url._replace(query=urlencode(query)).geturl()
    except Exception:
        raise SystemExit("Check the restricted worker connection and CA certificate.") from None
    os.execvp("python", ["python", "-m", "sfi_collectors.auto_refresh",
                         "--loop", "--state", str(state)])


if __name__ == "__main__":
    main()
