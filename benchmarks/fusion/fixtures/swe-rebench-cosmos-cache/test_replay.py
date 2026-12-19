import json
import shutil
import tempfile
import unittest
from pathlib import Path

import replay


class CosmosReplayTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("run.json", "patches.json", "observations.json", "released.csv"):
            shutil.copyfile(replay.HERE / name, self.root / name)

    def change(self, filename, fn):
        path = self.root / filename
        value = json.loads(path.read_bytes())
        fn(value)
        path.write_text(json.dumps(value))

    def test_public_choice_and_independent_grade(self):
        trial = replay.replay(self.root)
        self.assertEqual(trial["selected"], "direct")
        self.assertEqual(trial["tariff_micros"], 53726)
        results = trial["results"]
        self.assertEqual(
            results["direct"], {"public": 8, "hidden": 7, "fix": 2, "preserve": 128}
        )
        self.assertEqual(results["fresh"], results["direct"])
        self.assertEqual(
            results["peer"], {"public": 5, "hidden": 4, "fix": 0, "preserve": 128}
        )
        self.assertEqual(results["parent"], results["peer"])

    def test_confines_selection_to_public_observations(self):
        def change_hidden(data):
            for row in data["direct"]["hidden"].values():
                row["actual"] = "changed"

        self.change("observations.json", change_hidden)
        self.assertEqual(replay.replay(self.root)["selected"], "direct")

    def test_rejects_different_retry_request(self):
        self.change(
            "run.json", lambda v: v["calls"][1].update(request_sha256="different")
        )
        with self.assertRaisesRegex(ValueError, "retry changed"):
            replay.replay(self.root)

    def test_rejects_corrupt_patch_and_negative_cost(self):
        self.change("patches.json", lambda v: v.update(direct="changed"))
        with self.assertRaisesRegex(ValueError, "patch digest"):
            replay.replay(self.root)
        self.change("run.json", lambda v: v["calls"][0].update(cost_micros=-1))
        with self.assertRaisesRegex(ValueError, "call cost"):
            replay.replay(self.root)

    def test_rejects_incomplete_native_evidence(self):
        path = self.root / "released.csv"
        rows = path.read_text().splitlines()
        path.write_text("\n".join(rows[:-1]) + "\n")
        with self.assertRaisesRegex(ValueError, "incomplete released labels"):
            replay.replay(self.root)


if __name__ == "__main__":
    unittest.main()
