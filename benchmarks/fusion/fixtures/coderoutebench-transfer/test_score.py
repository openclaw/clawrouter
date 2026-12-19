import json
import unittest

from build import HERE, MODELS, SEEDS
from score import blind_policy, fit_select, mix


class TransferTests(unittest.TestCase):
    def test_source_cohort_and_primary_split(self):
        rows = [json.loads(l) for l in (HERE / "cases.jsonl").read_bytes().splitlines()]
        self.assertEqual(len(rows), 496)
        self.assertEqual(len({r["id"] for r in rows}), 496)
        self.assertEqual(sum("137" in r["test_seeds"] for r in rows), 148)
        for r in rows:
            self.assertEqual(len(r["accepts"]), len(MODELS))
            self.assertEqual(r["accepts"][-1], 1)
            self.assertTrue(set(r["test_seeds"]) <= set(SEEDS))

    def test_fit_uses_the_shipped_cost_mode(self):
        train = [{"id": "doc-1", "domain": "docs", "accepts": [1, 1], "costs": [2, 1]}]
        models = ["first", "cheap"]
        self.assertEqual(fit_select(train, models, ["docs"], None), {"docs": 0})
        self.assertEqual(fit_select(train, models, ["docs"], 0.02), {"docs": 1})

    def test_exact_and_under_budget_controls(self):
        fixed = {"cheap": {"acceptable": 9, "mean_cost": 1}, "costly": {"acceptable": 7, "mean_cost": 5}}
        self.assertEqual(mix(fixed, blind_policy(fixed, 3))["expected_acceptable"], 9)
        exact = mix(fixed, blind_policy(fixed, 3, exact=True))
        self.assertEqual((exact["expected_acceptable"], exact["expected_mean_cost"]), (8, 3))
        self.assertIsNone(blind_policy(fixed, 0))

    def test_budget_can_favor_a_mixed_policy(self):
        fixed = {"a": {"acceptable": 2, "mean_cost": 1}, "b": {"acceptable": 8, "mean_cost": 3}}
        result = mix(fixed, blind_policy(fixed, 2))
        self.assertEqual((result["first_probability"], result["expected_acceptable"]), (0.5, 5))


if __name__ == "__main__":
    unittest.main()
