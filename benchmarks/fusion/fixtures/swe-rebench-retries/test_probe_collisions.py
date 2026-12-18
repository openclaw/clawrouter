import json
from pathlib import Path
import unittest

from probe_collisions import comparisons, summarize


class ProbeCollisionsTest(unittest.TestCase):
    def test_equal_pass_counts_can_hide_different_behaviors(self):
        attempts = [
            {"model": model, "draw": draw, "passed": "10", "resolved": False}
            for model in ("opus", "sol")
            for draw in range(5)
        ]
        # Draw four is paired with the peer's draw zero.
        attempts[5].update(passed="01", resolved=True)
        mixed = [row for model, row in comparisons(["a", "b"], attempts) if model == "sol"]
        self.assertTrue(mixed[4]["available_rescues"])
        self.assertFalse(mixed[4]["rescues_with_identical_checks"])
        self.assertEqual(sum(row["identical_checks"] for row in mixed), 4)
        with self.assertRaises(ValueError):
            list(comparisons(["a", "b"], attempts[:-1]))

    def test_pinned_snapshot(self):
        path = Path(__file__).with_name("probe-observations.json")
        report = summarize(json.loads(path.read_bytes())["issues"])
        self.assertEqual(report["issues"], 6)
        for model, tied, rescues in (("sol", 29, 4), ("opus", 28, 5)):
            panel = report["panels"][model]
            self.assertEqual(panel["pairs"], 30)
            self.assertEqual(panel["primary_solved"], 12)
            self.assertEqual(panel["identical_checks"], tied)
            self.assertEqual(panel["available_rescues"], rescues)
            self.assertEqual(panel["rescues_with_identical_checks"], rescues)
            self.assertEqual(panel["regressions_with_identical_checks"], rescues)
