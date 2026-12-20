import unittest
from fractions import Fraction as F
from score import Point, best_control, comparison, load_rows


class CostControlTests(unittest.TestCase):
    def test_nonadjacent_workers_set_the_budget_frontier(self):
        controls = [Point("cheap", F(1), F(50)), Point("middle", F(3), F(53)), Point("strong", F(5), F(70))]
        result = best_control(controls, F(3))
        self.assertEqual((result.lower, result.upper, result.upper_probability, result.score), ("cheap", "strong", F(1, 2), 60))
        self.assertIsNone(best_control(controls, F(0)))

    def test_an_affordable_single_can_dominate_more_costly_models(self):
        controls = [Point("a", F(0), F(60)), Point("b", F(0), F(70)), Point("c", F(2), F(50))]
        for budget in (0, 1, 2, 3):
            m = best_control(controls, F(budget))
            self.assertEqual((m.lower, m.upper, m.cost, m.score), ("b", "b", 0, 70))

    def test_published_panels_remain_separate(self):
        observed = load_rows()
        data = comparison(observed)
        self.assertEqual(len(data), 55)
        for suite, table, controls, score, baseline in [
                ("DeepSWE v1.1", 3, 7, 76.1, 67.9404), ("Terminal-Bench 2.1", 3, 7, 86.5, 87.6),
                ("DeepSWE v1.1", 6, 20, 76.1, 71.8206)]:
            r, = [v for v in data if v["suite"] == suite and v["table"] == table and
                  v["handoff"] in ("Claude Opus 5 → GPT-5.6 Luna", "Claude Opus 5 (max) → GPT-5.6 Luna")]
            self.assertEqual((r["fixed_choices"], r["observed_pct"]), (controls, score))
            self.assertAlmostEqual(r["expected_control_pct"], baseline, places=4)
            self.assertLessEqual(r["lower_difference_after_rounding"], r["difference_pp"])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            comparison(observed + [observed[0]])

    def test_no_feasible_control_is_distinct_from_zero_accuracy(self):
        rows = [dict(table="3", suite="demo", start="primary", finish="", effort="", cost_usd="1", score_pct="0"),
                dict(table="3", suite="demo", start="primary", finish="peer", effort="", cost_usd="0.1", score_pct="0")]
        result, = comparison(rows)
        self.assertIsNone(result["expected_control_pct"])
        self.assertIsNone(result["lower_difference_after_rounding"])


if __name__ == "__main__":
    unittest.main()
