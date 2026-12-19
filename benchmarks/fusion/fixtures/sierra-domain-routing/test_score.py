import csv
from pathlib import Path
import unittest

from score import fit, split


class DomainReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with Path(__file__).with_name("tasks.csv").open(newline="") as stream:
            cls.rows = list(csv.DictReader(stream))

    def test_task_split_keeps_trials_together(self):
        training, evaluation = split(self.rows, "split_key")
        self.assertEqual((len(training), len(evaluation)), (139, 139))
        self.assertTrue({r["split_key"] for r in training}.isdisjoint(r["split_key"] for r in evaluation))
        default, policy = fit(training)
        self.assertEqual(default, "gpt")
        self.assertEqual(policy, {"airline": "opus", "retail": "gpt", "telecom": "opus"})

    def test_new_scenario_split_has_no_shared_scenario(self):
        training, evaluation = split(self.rows, "scenario_key")
        self.assertEqual((len(training), len(evaluation)), (130, 148))
        self.assertTrue({r["scenario_key"] for r in training}.isdisjoint(r["scenario_key"] for r in evaluation))

    def test_duplicate_tasks_fail(self):
        with self.assertRaises(ValueError):
            split([self.rows[0], self.rows[0]], "split_key")


if __name__ == "__main__":
    unittest.main()
