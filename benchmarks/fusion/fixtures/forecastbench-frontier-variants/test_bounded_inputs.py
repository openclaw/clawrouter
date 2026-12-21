import io
import json
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest

from bounded_inputs import DEC, SYSTEMS, system_rows
from replay import archive_releases


class BoundedForecastInputsTests(unittest.TestCase):
    def test_requires_declared_model_setting_and_forecast_origin(self):
        release = dict(model=SYSTEMS["gemini"][2], organization="ForecastBench", forecast_due_date=DEC,
                       question_set=f"{DEC}-llm.json", leaderboard_eligible=True, forecasts=[])
        self.assertEqual(system_rows([("gemini", release)], {}), {"gemini": {}})
        for field, value in (("model", "gemini-4-argon-high"), ("forecast_due_date", "2026-11-22"),
                             ("leaderboard_eligible", False)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                system_rows([("gemini", {**release, field: value})], {})

    def test_missing_and_duplicate_members_fail_closed(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "forecast.tar.gz"
            raw = json.dumps({"model": "example"}).encode()
            with tarfile.open(path, "w:gz") as archive:
                for _ in range(2):
                    header = tarfile.TarInfo("one.json")
                    header.size = len(raw)
                    archive.addfile(header, io.BytesIO(raw))
            with self.assertRaisesRegex(ValueError, "duplicate"):
                list(archive_releases(path, {"one.json": "model"}))
            with self.assertRaisesRegex(ValueError, "missing"):
                list(archive_releases(path, {"two.json": "model"}))
