from itertools import permutations
import unittest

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
