from itertools import permutations
import unittest

from order_inputs import project
from service_archive import Trial
from study import arm, report_usage, usage


class FrontierTests(unittest.TestCase):
    def test_unknown_agent_tariff_keeps_known_subtotal_and_user_cost(self):
        free = Trial(None, 1, None, 0.25, 100, 10, 2)
        paid = Trial("a", 0, 1.5, 0.5, 120, 20, 3)
        summary = report_usage(usage([free, paid]))
        self.assertIsNone(summary["agent_cost"])
        self.assertEqual(summary["priced_agent_subtotal"], 1.5)
        self.assertEqual(summary["unpriced_trajectories"], 1)
        self.assertEqual(summary["user_cost"], .75)
        self.assertEqual(summary["input_tokens"], 220)

    def test_all_distinct_assignments_count_existing_trials_repeatedly(self):
        index = {("task", i): Trial(str(i), int(i == 0), .5, .1, 100, 8, 2) for i in range(4)}
        r, outcomes = arm({"m": index}, ["task"], ["m"] * 3, tuple(permutations(range(4), 3)))
        self.assertEqual(outcomes, [.25])
        self.assertEqual(r["equal_attempt_usage"]["trajectories"], 72)
        self.assertEqual(r["early_usage"]["trajectories"], 72)

    def test_project_repeated_trials_tracks_each_distinct_transcript(self):
        tasks = {(str(t), i): Trial(f"proposal-{i}", 0, .2, .1, 10, 15, 2, f"transcript-{t}-{i}")
                 for t in range(10) for i in range(4)}
        projected = project("retail", {"m": tasks}, repeated_model="m")
        rows = projected["calibration"] + projected["held"]
        self.assertEqual(projected["models"], ["m"] * 3)
        self.assertEqual(len(rows), 240)
        self.assertEqual(len({tuple(r["digests"]) for r in rows}), 240)
        for row in rows:
            self.assertEqual(len(set(row["digests"])), 3)
            self.assertEqual(row["expectedDigest"], row["digests"][0])
