"""Single-instance scheduler. Each collection still runs through both rights gates."""
import argparse
import json
import os
import time
from datetime import datetime, timezone

from .cli import SOURCES, RightsNotApproved, collect
from .writer import CollectorWriter


def intervals():
    enabled = {}
    for name in SOURCES:
        seconds = int(os.getenv("SFI_INTERVAL_" + name.upper(), "0"))
        if seconds == 0:
            continue
        if seconds < 300:
            raise ValueError("Interval must be at least five minutes")
        enabled[name] = seconds
    return enabled


def run_one(name):
    try:
        return {"state": "finished", **collect(name, "scheduled")}
    except RightsNotApproved:
        return {"state": "disabled"}
    except Exception as error:
        code = type(error).__name__
        try:
            CollectorWriter().record_failure(*SOURCES[name][:2], "scheduled", code)
        except Exception:
            pass
        return {"state": "failed", "code": code}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    periods = intervals()
    if not periods:
        print("No collection intervals enabled")
        return
    due = dict.fromkeys(periods, 0)
    failures = dict.fromkeys(periods, 0)
    while True:
        for name, seconds in periods.items():
            if time.monotonic() < due[name]:
                continue
            result = run_one(name)
            print(json.dumps({"at": datetime.now(timezone.utc).isoformat(), "source": name, **result}), flush=True)
            failures[name] = min(4, failures[name] + 1) if result["state"] == "failed" else 0
            due[name] = time.monotonic() + seconds * 2 ** failures[name]
        if args.once:
            return int(any(failures.values()))
        time.sleep(max(1, min(due.values()) - time.monotonic()))


if __name__ == "__main__":
    raise SystemExit(main())
