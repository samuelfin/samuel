import os
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch, call

from sfi_collectors import auto_refresh as scheduler


class SchedulingTests(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = scheduler.open_state(self.directory)
        self.addCleanup(self.db.close)
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.collect = self.enterContext(patch.object(scheduler, "collect_series"))
        self.collect.return_value = {"received": 12, "inserted": 0}

    def test_closed_by_default_and_allowlisted(self):
        os.environ["SFI_IMF_ENABLED"] = "1"
        scheduler.tick(self.db)
        self.collect.assert_not_called()
        self.assertIsNone(scheduler.latest(self.db, "world_bank"))

    def test_restart_catchup_and_no_duplicate_fetch(self):
        for source in ("world_bank", "fred", "eia"):
            os.environ[f"SFI_{source.upper()}_ENABLED"] = "1"
        scheduler.tick(self.db, lambda: 100)
        second = scheduler.open_state(self.directory)
        self.addCleanup(second.close)
        scheduler.tick(second, lambda: 101)
        self.assertEqual(self.collect.call_count, 3)
        self.collect.reset_mock()
        scheduler.tick(second, lambda: 21700)
        self.assertEqual(self.collect.call_args_list, [call("eia", "scheduled"), call("fred", "scheduled")])
        self.collect.reset_mock()
        scheduler.tick(second, lambda: 500000)
        self.assertEqual(self.collect.call_count, 3)

    def test_failure_isolated_and_redacted(self):
        os.environ.update(SFI_EIA_ENABLED="1", SFI_FRED_ENABLED="1")
        self.collect.side_effect = [RuntimeError("sensitive"), {"received": 12, "inserted": 1}]
        self.assertTrue(scheduler.tick(self.db, lambda: 0))
        self.assertEqual(scheduler.latest(self.db, "fred")[3:6], ("success", 12, 1))
        out = StringIO()
        with redirect_stdout(out):
            scheduler.report(self.db)
        self.assertNotIn("sensitive", out.getvalue() + str(list(self.db.iterdump())))
        self.collect.side_effect = None
        scheduler.tick(self.db, lambda: 1199)
        self.assertEqual(self.collect.call_count, 2)
        scheduler.tick(self.db, lambda: 1200)
        self.assertEqual(scheduler.latest(self.db, "eia")[1:4], (22800, 0, "success"))

    def test_retry_limit_and_invalid_results(self):
        os.environ["SFI_FRED_ENABLED"] = "1"
        self.collect.return_value = {"received": 0, "inserted": 0}
        for now in (0, 1200, 3600, 8400):
            self.assertTrue(scheduler.tick(self.db, lambda: now))
        self.assertEqual(scheduler.latest(self.db, "fred")[1:4], (30000, 0, "failed"))

    def test_crash_lease(self):
        scheduler.claim(self.db, "fred", 0)
        self.assertIsNone(scheduler.claim(self.db, "fred", 3599))
        self.assertIsNotNone(scheduler.claim(self.db, "fred", 3600))
        self.assertEqual(self.db.execute("SELECT status FROM attempts WHERE id=1").fetchone()[0],
                         "interrupted")
