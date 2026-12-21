import unittest

from review_signal import FIRST, PEER, bounded_costs, choose


class ReviewSignalTests(unittest.TestCase):
    def test_gate_and_reviewer_have_separate_costs(self):
        picked, costs = choose("numeric_confirmed", False, False, (70, 100), (70, 100))
        self.assertEqual((picked, costs["translations"], costs["sol_ratings"]), (FIRST, 1, 0))
        picked, costs = choose("under80_confirmed", True, True, (80, 100), (70, 100))
        self.assertEqual((picked, costs["translations"], costs["sol_ratings"]), (FIRST, 1, 1))
        picked, costs = choose("confirmed", False, False, (75, 85), (65, 75))
        self.assertEqual((picked, costs["translations"], costs["terra_ratings"]), (PEER, 2, 2))
        self.assertEqual(choose("confirmed", True, True, (75, 85), (65, 74))[0], FIRST)

    def test_early_veto_and_both_judge_orders(self):
        rows = [dict(sol=(80, 91), terra=(95, 100)), dict(sol=(90, 100), terra=(90, 100))]
        costs = bounded_costs(rows)
        self.assertEqual({v["switches"] for v in costs.values()}, {1})
        self.assertEqual(costs["sol_late"]["translations"], 4)
        self.assertEqual(costs["sol_early"]["translations"], 3)
        self.assertEqual(costs["terra_late"]["translations"], 3)
