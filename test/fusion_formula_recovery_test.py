import json
import subprocess
import sys
import unittest
from decimal import Decimal, Inexact, localcontext
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from fusion_formula_recovery import compute, parse, recover_formula, recover_with_model


class FormulaCaller(unittest.TestCase):
    def test_model_preference_and_visible_failure(self):
        samples = [{"fields": {"B": 3, "A": a}, "value": a * 3} for a in (1, 2, 5)]
        self.assertEqual(
            recover_formula("=A*3", samples),
            {"formula": "=A*3", "status": "model", "model_matches": 3},
        )
        self.assertEqual(
            recover_formula("A+B", samples),
            {"formula": "A*B", "status": "search", "model_matches": 0},
        )
        self.assertEqual(recover_formula(None, samples)["formula"], "A*B")

    def test_deferred_provider_runs_only_after_search_misses(self):
        calls = []

        def propose():
            calls.append(True)
            return "A*A+7"

        local = [{"fields": {"A": x, "B": 3}, "value": x * 3} for x in (1, 2, 5)]
        missing = [{"fields": {"A": x}, "value": x * x + 7} for x in (1, 2, 5)]
        self.assertEqual(
            recover_with_model(local, propose),
            {"status": "search", "formula": "A*B", "model_called": False},
        )
        self.assertEqual(calls, [])
        self.assertEqual(
            recover_with_model(missing, propose),
            {"status": "model", "formula": "A*A+7", "model_called": True},
        )
        self.assertEqual(calls, [True])
        self.assertEqual(
            recover_with_model(missing, lambda: None)["status"], "unresolved"
        )
        self.assertEqual(
            recover_with_model(missing, lambda: "A-1")["status"], "unresolved"
        )

    def test_calibrate_bounded_scale_offset_and_nonlinear_miss(self):
        for xs, ys, expected in [
            ((0, 4, 12), (0, -3, -9), -15),
            ((1, 3, 9), ("1.375", "3.375", "9.375"), "20.375"),
        ]:
            samples = [
                {"fields": {"A": x}, "value": y} for x, y in zip(xs, ys, strict=True)
            ]
            with localcontext() as ctx:
                ctx.prec = 2
                ctx.traps[Inexact] = True
                res = recover_with_model(samples, self.fail, fit_constants=True)
            self.assertEqual(
                (res["status"], res["model_called"]), ("calibrated", False)
            )
            self.assertEqual(
                compute(parse(res["formula"]), {"A": 20}), Decimal(expected)
            )
        for ys in [(12, 15, 21), (0, 0, 0), (1000002, 1000003, 1000004)]:
            samples = [
                {"fields": {"A": x}, "value": y}
                for x, y in zip((1, 2, 3), ys, strict=True)
            ]
            self.assertEqual(
                recover_with_model(samples, fit_constants=True),
                {"status": "unresolved", "formula": None, "model_called": False},
            )
        self.assertEqual(
            recover_with_model(samples, lambda: "A+1000001", fit_constants=True)[
                "status"
            ],
            "model",
        )

    def test_scale_of_repeating_ratio_and_exact_half_rounding(self):
        rows = [
            {"fields": {"A": a, "B": b}, "value": y}
            for a, b, y in [(1, 3, 1), (10, 6, 5), (54, 9, 18)]
        ]
        answer = recover_with_model(rows, self.fail, fit_constants=True)
        self.assertEqual(answer["status"], "calibrated")
        self.assertEqual(
            compute(parse(answer["formula"]), {"A": 17, "B": 2}), Decimal("25.5")
        )
        for x, expected in [("-1.25", "-1.3"), ("1.25", "1.3")]:
            self.assertEqual(
                compute(parse("ROUND(A,1)"), {"A": x}, exact_rational=True),
                Decimal(expected),
            )

    def test_calibration_cli_and_default_behavior(self):
        rows = [{"fields": {"B": v}, "value": v + 5} for v in (1, 4, 11)]
        self.assertEqual(recover_with_model(rows, lambda: None)["status"], "unresolved")
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.json"
            path.write_text(json.dumps({"examples": rows}))
            result = json.loads(
                subprocess.check_output(
                    [
                        sys.executable,
                        SCRIPTS / "fusion_formula_recovery.py",
                        "--fit-constants",
                        path,
                    ]
                )
            )
            self.assertEqual(
                (result["status"], result["model_called"]), ("calibrated", False)
            )

    def test_provider_error_propagates_without_retry(self):
        calls = []

        def failed():
            calls.append(True)
            raise TimeoutError("provider did not complete")

        rows = [{"fields": {"A": x}, "value": x * x + 7} for x in (1, 2, 5)]
        with self.assertRaises(TimeoutError):
            recover_with_model(rows, failed)
        self.assertEqual(calls, [True])

    def test_peer_is_checked_only_as_the_alternate(self):
        rows = [{"fields": {"A": a, "B": 3}, "value": a * 3} for a in (1, 2, 5)]
        self.assertEqual(
            recover_formula("A+B", rows, peer_formula="B*A")["status"], "peer"
        )
        self.assertEqual(
            recover_formula("A*B", rows, peer_formula="B*A")["status"], "model"
        )
        self.assertEqual(
            recover_formula("A+B", rows, peer_formula=None)["status"], "unresolved"
        )
        self.assertEqual(
            recover_formula("A+B", rows, peer_formula="A-2")["status"], "unresolved"
        )

    def test_caller_decimal_context_isolated(self):
        examples = [
            {"fields": {"A": a}, "value": a + 1}
            for a in (123456789, 234567890, 345678901)
        ]
        with localcontext() as ctx:
            ctx.prec = 6
            ctx.traps[Inexact] = True
            self.assertEqual(recover_formula("A+1", examples)["status"], "model")
            self.assertEqual(ctx.prec, 6)
            self.assertTrue(ctx.traps[Inexact])

    def test_abstains_on_unrecovered_operation(self):
        samples = [{"fields": {"A": a}, "value": a * a + 7} for a in (1, 2, 5)]
        self.assertEqual(
            recover_formula("A", samples),
            {"status": "unresolved", "formula": None, "model_matches": 0},
        )

    def test_distinct_finite_inputs_and_consistent_fields(self):
        valid = [{"fields": {"A": a}, "value": a} for a in (1, 2, 3)]
        for invalid in [
            valid[:2],
            [valid[0]] * 3,
            [*valid[:2], {"fields": {"B": 3}, "value": 3}],
            [*valid[:2], {"fields": {"A": "NaN"}, "value": 3}],
            [*valid[:2], {"fields": {"A": True}, "value": 3}],
        ]:
            with (
                self.subTest(invalid=invalid),
                self.assertRaises((ValueError, TypeError)),
            ):
                recover_formula(None, invalid)

    def test_cli_preserves_decimal_input_and_handles_invalid_request(self):
        with TemporaryDirectory() as tmp:
            inp = Path(tmp) / "input.json"
            inp.write_text(
                '{"formula":"A-B","examples":['
                '{"fields":{"A":10000000000000001.0,"B":10000000000000000.0},"value":1},'
                '{"fields":{"A":3,"B":1},"value":2},'
                '{"fields":{"A":5,"B":1},"value":4}]}'
            )
            cmd = [sys.executable, SCRIPTS / "fusion_formula_recovery.py", inp]
            self.assertEqual(
                json.loads(subprocess.check_output(cmd))["status"], "model"
            )
            inp.write_text('{"examples":[]}')
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
            self.assertEqual(proc.returncode, 2)
            self.assertIn("formula and examples", proc.stderr)
