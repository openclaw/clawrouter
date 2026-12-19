import csv
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from replay import ROOT, ballot, released, replay


class ReplayTest(unittest.TestCase):
    def test_native_grades(self):
        result = replay()
        self.assertEqual(result["tariff_usd_micros"], 56356)
        self.assertEqual(len(result["unscored_pytest_nodes"]), 1)
        for actor, states, modern, target, preserved in (
            ("parent", 6, 6, 0, 27), ("direct", 12, 0, 0, 26), ("reference", 12, 6, 1, 27)
        ):
            with self.subTest(actor=actor):
                program = result["programs"][actor]
                self.assertEqual(program["state_or_error_passes"], states)
                self.assertEqual(program["modern_optimized_queries"], modern)
                self.assertEqual(program["released"], {"FAIL_TO_PASS": target, "PASS_TO_PASS": preserved})

    def test_panel_coverage(self):
        result = replay()["programs"]
        self.assertEqual(result["parent"]["failures_found"], {
            "fixed3": 1, "fixed6": 3, "shared": 2, "retry": 2, "cross": None,
            "shared+retry": 3, "shared+cross": None})
        self.assertEqual(result["direct"]["failures_found"]["shared+retry"], 0)
        self.assertIsNone(ballot(["legacy.running"] * 2))
        self.assertIsNone(ballot(["legacy.running", "legacy.empty", "modern.empty", "modern.running"]))

    def test_trace_is_bound_even_when_return_values_match(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("run.json", "observations.jsonl", "released.csv", "direct.patch", "reference.patch"):
                shutil.copyfile(ROOT / name, root / name)
            file = root / "observations.jsonl"
            file.write_text(file.read_text().replace('"--only-job-state"', '"--different"'))
            with self.assertRaisesRegex(ValueError, "observations.jsonl"):
                replay(root)

    def test_pytest_labels_preserve_full_node_outcomes(self):
        with (ROOT / "released.csv").open(newline="") as stream:
            rows = list(csv.DictReader(stream))
        self.assertEqual(len(rows), 31)
        groups, unscored = released(rows)
        self.assertEqual([len(groups[k]) for k in ("FAIL_TO_PASS", "PASS_TO_PASS")], [1, 27])
        self.assertEqual(len(unscored), 1)
        collapsed = next(r for r in rows if " " in r["pytest_node"] and "linuxproc" in r["pytest_node"])
        collapsed["parent"] = "failed"
        with self.assertRaisesRegex(ValueError, "conflicting outcomes"):
            released(rows)

    def test_revisions_match_the_direct_source(self):
        manifest = json.loads((ROOT / "run.json").read_bytes())
        hashes = manifest["source_sha256"]
        self.assertEqual(hashes["direct"], hashes["neutral"])
        self.assertEqual(hashes["direct"], hashes["reviewed"])
        self.assertEqual(len(set(hashes.values())), 3)


if __name__ == "__main__":
    unittest.main()
