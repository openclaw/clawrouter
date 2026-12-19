import unittest
from decimal import Decimal as D

import budget


def row(first_cost, second_cost, first, second, domain="a"):
    return {"domain": domain, "accepts": [first, 0, 0, 0, second],
            "costs": [D(first_cost), D(20), D(20), D(20), D(second_cost)]}


class BudgetTests(unittest.TestCase):
    def test_tied_prices_cannot_split_and_all_first_calls_are_charged(self):
        rows = [row("1", "2", 0, 1), row("1", "2", 0, 1)]
        self.assertEqual(budget.fit_gate(rows, D("5.99")), ("never", None))
        gate = budget.fit_gate(rows, D(6))
        self.assertEqual(gate, ("high", D(1)))
        self.assertEqual(budget.pair_report(rows, gate)["mean_cost"], D(3))
        self.assertIsNone(budget.fit_gate(rows, D("1.99")))

    def test_gate_ignores_grade_and_second_price_at_decision_time(self):
        rows = [row("0.10", "1", 1, 0), row("0.20", "1", 0, 1)]
        gate = budget.fit_gate(rows, D("1.3"))
        self.assertEqual(gate, ("high", D("0.20")))
        held = [row("0.20", "7", 1, 0), row("0.10", "0", 0, 1)]
        result = budget.pair_report(held, gate)
        self.assertEqual((result["rescues"], result["regressions"]), (0, 1))
        self.assertEqual(result["mean_cost"], D("3.65"))

    def test_budget_shared_across_categories_and_may_be_underspent(self):
        rows = [row("0.2", "4", 1, 1, "a"), row("0.2", "2", 0, 1, "b")]
        self.assertIsNone(budget.budget_table(rows, D("0.39")))
        self.assertEqual(budget.budget_table(rows, D("2.19")), {"a": 0, "b": 0})
        self.assertEqual(budget.budget_table(rows, D("2.21")), {"a": 0, "b": 4})

    def test_blind_mixture_charges_each_endpoint(self):
        options = {"a": {"acceptable": 2, "mean_cost": D(1)}, "b": {"acceptable": 5, "mean_cost": D(4)}}
        out = budget.blind_result(options, options, D(3))
        self.assertAlmostEqual(out["acceptable"], D(4))
        self.assertAlmostEqual(out["mean_cost"], D(3))
        self.assertIsNone(budget.blind_result(options, options, D("0.99")))
