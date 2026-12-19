import csv
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import replay


class WindowReplayTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("study.json", "patches.json", "released.csv"):
            shutil.copyfile(replay.HERE / name, self.root / name)

    def edit_json(self, name, change):
        path = self.root / name
        value = json.loads(path.read_bytes())
        change(value)
        path.write_text(json.dumps(value))

    def test_matched_draws_and_baseline_fallback(self):
        rows = replay.replay(self.root)
        self.assertEqual(len(rows), 6)
        for row in rows:
            if row["arm"] == "literal":
                self.assertEqual(row["program"], "baseline")
                self.assertEqual((row["standalone"], row["grid"], row["fix"], row["preserve"]), (4, 24, 2, 125))
        self.assertEqual([r["fix"] for r in rows if r["arm"] == "callers"], [2, 6, 6])

    def test_missing_arm(self):
        self.edit_json("study.json", lambda study: study["draws"].pop())
        with self.assertRaisesRegex(ValueError, "unmatched"):
            replay.replay(self.root)

    def test_changed_generated_edit(self):
        self.edit_json("patches.json", lambda patches: patches.update({"draw2-callers": ""}))
        with self.assertRaisesRegex(ValueError, "combined patch"):
            replay.replay(self.root)

    def test_missing_preservation_result(self):
        path = self.root / "released.csv"
        rows = path.read_text().splitlines()
        path.write_text("\n".join(rows[:-1]) + "\n")
        with self.assertRaisesRegex(ValueError, "incomplete"):
            replay.replay(self.root)

    def test_duplicate_release_label(self):
        path = self.root / "released.csv"
        with path.open(newline="") as stream:
            rows = list(csv.reader(stream))
        with path.open("a", newline="") as stream:
            csv.writer(stream).writerow(rows[1])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            replay.replay(self.root)

    def test_cost_includes_empty_edits(self):
        self.edit_json("study.json", lambda study: study.update(tariff_micros=0))
        with self.assertRaisesRegex(ValueError, "cost"):
            replay.replay(self.root)


if __name__ == "__main__":
    unittest.main()
