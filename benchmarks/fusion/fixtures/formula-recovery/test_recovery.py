import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from deco_score import answer
from extra_row import choose_row, plan_case
from fusion_formula_recovery import compute, matches, parse, search
from intervention import compare, pilot_templates
from score import choose, delivered_results, perturb


class FormulaRecovery(unittest.TestCase):
    def test_unresolved_not_credited_for_an_accidentally_correct_hidden_row(self):
        rows = [
            {
                "arms": {"primary": {"visible": 0, "held": 2}},
                "n_held": 2,
                "selected": {"Qwen + search": "primary"},
            }
        ]
        self.assertEqual(
            delivered_results(rows),
            {
                "delivered": 0,
                "correct_delivered": 0,
                "wrong_delivered": 0,
                "unresolved": 1,
            },
        )

    def test_pilot_template_transfers_across_field_names_and_order(self):
        def example(a, b, names):
            return {"fields": {names[0]: a, names[1]: b}, "value": a + 2 * b}

        inputs = [(1, 4), (2, 1), (5, 3), (8, 6)]
        pilot_rows = [example(a, b, ("A", "B")) for a, b in inputs]
        pilot = {
            "id": "train",
            "examples": pilot_rows[:3],
            "held": pilot_rows[3:],
            "relation": "A+2*B",
        }
        accepted, counts = pilot_templates(
            [pilot],
            {"train": {"primary": {"formula": "A+2*B"}, "peer": {"formula": "B+A"}}},
        )
        self.assertEqual(
            counts, {"source_cases": 1, "accepted_attempts": {"primary": 1}}
        )
        transfer = [example(a, b, ("Z", "C")) for a, b in inputs]
        result = compare(
            {"id": "eval", "examples": transfer[:3], "held": transfer[3:]},
            {"formula": "ABSTAIN", "input": 70, "output": 8},
            accepted,
        )
        self.assertEqual(
            (result["baseline"], result["with_reuse"]), ("unresolved", "correct")
        )
        self.assertEqual((result["baseline_calls"], result["reuse_calls"]), (1, 0))

    def test_query_uses_inputs_only_and_preserves_grading_rows(self):
        def row(a, b, y):
            return {"fields": {"A": a, "B": b}, "value": y}

        case = {
            "examples": [row(i, i, i) for i in [1, 2, 3]],
            "held": [row(4, 4, 4), row(5, 8, 8), row(6, 12, 12), row(7, 13, 13)],
        }
        attempts = {
            stage: {"formula": expr}
            for stage, expr in [("primary", "A"), ("peer", "B"), ("retry", "A")]
        }
        choices, size, final, score = plan_case(case, attempts)
        self.assertEqual(
            (size, choices["active"]["index"], choices["random"]["index"]), (2, 1, 0)
        )
        self.assertGreater(score, 0)
        self.assertEqual(choices["active"]["formula"], "B")
        self.assertEqual(final, case["held"][2:])
        case["held"][2:] = [row(15, 99, 0), row(25, 77, -9)]
        self.assertEqual(plan_case(case, attempts)[0], choices)
        case["held"][1]["value"] = -8
        changed = plan_case(case, attempts)[0]["active"]
        self.assertEqual(changed["index"], 1)
        self.assertIsNone(changed["formula"])

    def test_query_counts_undefined_prediction_and_breaks_ties_by_order(self):
        fields = [{"A": 0}, {"A": 1}]
        self.assertEqual(choose_row([parse("1/A"), parse("NOFIELD")], fields), (1, 1))
        self.assertEqual(choose_row([parse("A"), parse("A")], fields), (0, 0))

    def test_deco_staged_calls_and_observed_formula_checks(self):
        rows = [{"fields": {"A": a}, "value": a * a + 7} for a in [1, 2, 5]]
        miss = {"formula": "A+1"}
        hit = {"formula": "A*A+7"}
        pool = {"primary": miss, "peer": hit}
        self.assertEqual(
            answer(rows, None, pool, ("primary", "peer"), False),
            ("A*A+7", [miss, hit], "peer"),
        )
        self.assertEqual(
            answer(rows, None, {"primary": hit}, ("primary", "peer"), False),
            ("A*A+7", [hit], "primary"),
        )
        self.assertEqual(
            answer(rows, "A*A+7", {}, ("primary", "peer"), True), ("A*A+7", [], "local")
        )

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
