import json
from pathlib import Path
import unittest

from replay import async_cases, replay, sync_cases

ROOT = Path(__file__).resolve().parent


class ReactiveReplayTests(unittest.TestCase):
    def setUp(self):
        self.study = json.loads((ROOT / "study.json").read_bytes())
        self.obs = json.loads((ROOT / "observations.json").read_bytes())

    def test_source_grades_and_gate_decisions(self):
        report = replay(self.study, self.obs)
        rows = report["sources"]
        self.assertEqual(len(rows), 12)
        self.assertEqual((rows["parent"]["targets"], rows["reference"]["targets"]), (0, 2))
        self.assertTrue(all(r["preservation"] == 94 for r in rows.values()))
        for name in self.study["archived"]:
            self.assertTrue(all(rows[name]["sync"].values()))
            self.assertEqual(rows[name]["targets"], 1 if name == "O3" else 2)
        for row in report["choices"]:
            expected = row["primary"]
            if row["gate"] == "postGrade" and expected == "O3":
                expected = "O4" if row["policy"] == "same" else "S4"
            self.assertEqual(row["selected"], expected)
        self.assertEqual(len(report["choices"]), 40)

    def test_sharing_and_delivery_are_independent(self):
        result = replay(self.study, self.obs)["sources"]["reference"]["async"]
        self.assertEqual(result["pipe/late"], {"correct": False, "shared": True})
        self.assertEqual(result["pipe/overlap"], {"correct": True, "shared": True})

    def test_missing_or_premature_observations_fail(self):
        group = self.obs["async"][0]["observations"]
        group["pipe/late"]["completedBeforeReads"][0] = []
        with self.assertRaises(ValueError):
            async_cases(group)
        sync = self.obs["sync"][0]["observations"]
        sync["four"].clear()
        with self.assertRaises(ValueError):
            sync_cases(sync)


if __name__ == "__main__":
    unittest.main()
