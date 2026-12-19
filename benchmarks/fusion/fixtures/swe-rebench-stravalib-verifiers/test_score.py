import csv
import json
import unittest

from quota_probe import BASE3, case_id, cases, expected
from score import ROOT, choices, digest, failures, read_measurements


class QuotaTests(unittest.TestCase):
    def test_half_day_boundary_and_exhaustion(self):
        self.assertEqual(expected(("medium", 50, 499, "morning")), 1.2)
        self.assertEqual(expected(("medium", 50, 500, "morning")), 86.52)
        self.assertEqual(expected(("low", 99, 100, "near_midnight")), 60)
        self.assertEqual(expected(("high", 100, 1000, "morning")), 43260)

    def test_both_header_methods_are_bound(self):
        observed = {case_id(c): {"GET": 0, "POST": 0.0} for c in cases()}
        original = digest(observed)
        observed[case_id(BASE3[0])]["POST"] = 1
        self.assertNotEqual(digest(observed), original)
        del observed[case_id(BASE3[0])]["POST"]
        with self.assertRaisesRegex(ValueError, "missing method"):
            digest(observed)

    def test_invalid_choice_is_never_scored(self):
        valid = {"priority": "low", "short_used": 0, "day_used": 100, "clock": "morning"}
        self.assertEqual(choices([valid, valid, {**valid, "short_used": False}]), [("low", 0, 100, "morning")])
        self.assertEqual(choices([valid] * 4), [])

    def test_live_writer_and_independent_verifier(self):
        run = json.loads((ROOT / "run.json").read_bytes())
        values = read_measurements(run)
        self.assertEqual(len(failures(cases(), values["parent"])), 47)
        self.assertFalse(failures(cases(), values["direct"]))
        self.assertFalse(failures(cases(), values["reference"]))
        selected = choices(run["verifiers"]["shared"]["cases"])
        self.assertEqual({c[0] for c in failures(selected, values["parent"])}, {"low", "medium"})
        self.assertFalse(run["verifiers"]["cross"]["available"])
        self.assertFalse(run["verifiers"]["retry"]["available"])

    def test_released_grades(self):
        with (ROOT / "released.csv").open(newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len({r["node"] for r in rows}), len(rows))
        for label, count in (("FAIL_TO_PASS", 2), ("PASS_TO_PASS", 26)):
            group = [row for row in rows if row["class"] == label]
            self.assertEqual(len(group), count)
            for row in group:
                self.assertEqual(row["parent"], "failed" if label == "FAIL_TO_PASS" else "passed")
                self.assertEqual((row["direct"], row["reference"]), ("passed", "passed"))


if __name__ == "__main__":
    unittest.main()
