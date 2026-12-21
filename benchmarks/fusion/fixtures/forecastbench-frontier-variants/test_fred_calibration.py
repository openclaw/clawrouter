import unittest

from fred_calibration import evaluate, fit_weights, scores
from replay import aligned, cohort, unique_rows
from test_base_rates import row


class FredCalibrationTests(unittest.TestCase):
    def test_fit_and_rate_are_frozen_before_holdout(self):
        history = [row("a", "fred", 1, 0.5, 0.5), row("b", "fred", 0, 0.5, 0.5)]
        fit = [row("a", "fred", 0, 1, 0), row("c", "fred", 1, 0, 1)]
        one = evaluate(history, fit, [row("x", "fred", 1, 0.2, 0.8)])
        two = evaluate(history, fit, [row("x", "fred", 0, 0.2, 0.8)])
        self.assertEqual(
            one["model_weight_twentieths"], {"gpt": 0, "claude": 20, "mean": 0}
        )
        self.assertEqual(one["model_weight_twentieths"], two["model_weight_twentieths"])
        self.assertEqual(one["december"]["logical_model_forecasts"]["cal_mean"], 0)
        self.assertNotEqual(
            one["december"]["brier"]["claude"], two["december"]["brier"]["claude"]
        )
        self.assertEqual(one["december_new_series"]["items"], 1)

    def test_spread_identity_and_item_wins(self):
        cases = [row("a", "fred", 1, 0.2, 0.8), row("b", "fred", 0, 0.3, 0.3)]
        result = scores(cases, dict.fromkeys(("gpt", "claude", "mean"), 20), 0.5)
        b = result["brier"]
        self.assertAlmostEqual(
            (b["gpt"] + b["claude"]) / 2 - b["mean"],
            result["mean_squared_spread_over_four"],
        )
        self.assertEqual(result["calibrated_mean_vs"]["cal_claude"]["losses"], 1)
        self.assertEqual(result["calibrated_mean_vs"]["cal_claude"]["ties"], 1)
        self.assertEqual(result["logical_model_forecasts"]["cal_mean"], 4)
        with self.assertRaises(ValueError):
            fit_weights([], 0.5)

    def test_historical_source_owns_its_then_published_truth(self):
        day, target = "2026-10-25", "2026-11-01"
        item = {
            "id": "x",
            "source": "fred",
            "question": "Question?",
            "resolution_dates": [target],
        }
        selected = cohort(
            [item, dict(item, id="z", resolution_dates=[])], day, [7], source="fred"
        )
        label = dict(
            item, resolved=True, resolved_to=0, resolution_date=target, direction=None
        )
        by_key = unique_rows(
            [label, dict(label, source="other")], selected, source="fred"
        )
        receipt = dict(
            label, resolved_to=1, imputed=False, forecast_due_date=day, forecast=0.84
        )
        systems = {"gpt": {("x", target): receipt}}
        self.assertEqual(
            aligned(selected, by_key, systems, day, historical_snapshot=True)[0][0][2],
            0,
        )
        with self.assertRaises(ValueError):
            aligned(selected, by_key, systems, day)
        receipt["imputed"] = True
        self.assertFalse(
            aligned(selected, by_key, systems, day, historical_snapshot=True)[0]
        )
