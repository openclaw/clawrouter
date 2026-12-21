import unittest
from decimal import Decimal

from expressions import compute, matches, parse, search
from score import choose, perturb


class FormulaRecovery(unittest.TestCase):
    def test_exact_literal(self):
        self.assertEqual(
            compute(parse("10000000000000000.0 + 1 - 10000000000000001.0"), {}),
            Decimal(0),
        )

    def test_arithmetic(self):
        self.assertEqual(
            compute(parse("=ROUND(AVERAGE(A, B)*-2, 1)"), {"A": 1, "B": 1.25}),
            Decimal("-2.3"),
        )
        self.assertIsNone(compute(parse("A/B"), {"A": 1, "B": 0}))
        self.assertIsNone(compute(parse("ABSTAIN"), {"A": 1}))
        self.assertIsNone(compute(parse("A**2"), {"A": 4}))
        self.assertIsNone(compute(parse("UNKNOWN(A)"), {"A": 4}))

    def test_search_and_witness_gate(self):
        rows = [{"fields": {"A": i, "B": 3}, "value": i * 3} for i in (1, 2, 5)]
        self.assertTrue(all(matches(parse(search(rows)), r) for r in rows))
        self.assertEqual(choose({"primary": 2, "peer": 3}, "peer", 3), "peer")
        self.assertEqual(choose({"primary": 3, "peer": 3}, "peer", 3), "primary")
        self.assertEqual(choose({"primary": 0, "peer": 2}, "peer", 3), "primary")

    def test_perturb_changes_only_one_field_and_omits_undefined_reference(self):
        case = {
            "relation": "A/B",
            "held": [{"fields": {"A": "2", "B": "1"}, "value": "2"}],
        }
        rows = list(perturb(case))
        self.assertEqual(len(rows), 3)
        self.assertTrue(
            all(
                sum(r["fields"][k] != v for k, v in case["held"][0]["fields"].items())
                == 1
                for r in rows
            )
        )
        self.assertTrue(all(matches(parse("A/B"), r) for r in rows))
