"""Single-host scheduler for the three authorised international adapters."""
import argparse
import json
import os
import sqlite3
import sys
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from .international import collect_series

INTERVALS = {"world_bank": 43200, "eia": 21600, "fred": 21600}
LEASE = 3600
RETRIES = (1200, 2400, 4800)


def open_state(directory):
    directory.mkdir(exist_ok=True, parents=True)
    db = sqlite3.connect(directory / "refresh.sqlite3", timeout=10)
    db.execute("""CREATE TABLE IF NOT EXISTS attempts (
        id INTEGER PRIMARY KEY, source TEXT, started INTEGER, due INTEGER,
        failures INTEGER, status TEXT, received INTEGER, inserted INTEGER,
        skipped INTEGER)""")
    db.execute("CREATE INDEX IF NOT EXISTS by_source ON attempts(source, id)")
    return db


def latest(db, source):
    return db.execute("""SELECT id,due,failures,status,received,inserted,skipped,started
        FROM attempts WHERE source=? ORDER BY id DESC LIMIT 1""", (source,)).fetchone()


def claim(db, source, now):
    with db:
        db.execute("BEGIN IMMEDIATE")
        prev = latest(db, source)
        if prev and now < prev[1]:
            return None
        if prev and prev[3] == "running":
            db.execute("UPDATE attempts SET status='interrupted' WHERE id=?", (prev[0],))
        failures = prev[2] if prev else 0
        row = db.execute("""INSERT INTO attempts(source, started, due, failures, status)
            VALUES (?, ?, ?, ?, 'running')""", (source, now, now + LEASE, failures))
        return row.lastrowid, failures


def tick(db, clock=time.time):
    failed = False
    for source, interval in INTERVALS.items():
        if os.getenv(f"SFI_{source.upper()}_ENABLED") != "1":
            continue
        job = claim(db, source, int(clock()))
        if job is None:
            continue
        row_id, failures = job
        try:
            result = collect_series(source, "scheduled")
            received, inserted = int(result["received"]), int(result["inserted"])
            skipped = len(result.get("unlicensed", []))
            if received <= 0 or not 0 <= inserted <= received:
                raise ValueError("Invalid result counts")
            status, delay, failures = "success", interval, 0
        except Exception:
            # API errors may contain URLs, tokens or connection strings.
            received = inserted = skipped = None
            failed = True
            if failures < len(RETRIES):
                status, delay, failures = "retry", RETRIES[failures], failures + 1
            else:
                status, delay, failures = "failed", interval, 0
        with db:
            db.execute("""UPDATE attempts SET status=?, due=?, failures=?, received=?,
                inserted=?, skipped=? WHERE id=? AND status='running'""",
                (status, int(clock()) + delay, failures, received, inserted, skipped, row_id))
    return failed


def utc(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat()


def report(db):
    for source in INTERVALS:
        row = latest(db, source)
        if row:
            _, due, _, status, received, inserted, skipped, started = row
            print(json.dumps(dict(provider=source, last_attempt=utc(started), status=status,
                                  received=received, inserted=inserted, unlicensed=skipped,
                                  next_check_or_lease_expiry=utc(due))), flush=True)
        else:
            print(json.dumps(dict(provider=source, status="never run")), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", type=Path, default=Path(".state"))
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--once", action="store_true")
    mode.add_argument("--status", action="store_true")
    mode.add_argument("--loop", action="store_true")
    args = parser.parse_args()
    with closing(open_state(args.state)) as db:
        if args.status:
            report(db)
            return 0
        if not any(os.getenv(f"SFI_{s.upper()}_ENABLED") == "1" for s in INTERVALS):
            print("No international sources enabled", file=sys.stderr)
            return 2
        while True:
            failed = tick(db)
            report(db)
            if args.once:
                return int(failed)
            time.sleep(300)


if __name__ == "__main__":
    sys.exit(main())
