import unittest

from base_rates import choose_arms, evaluate, examples, fit, rates


def row(item, category, outcome, gpt, claude):
    return ((item, "test-date"), category, outcome, {("gpt", 3): gpt, ("claude", 3): claude})


class HistoricalRateTests(unittest.TestCase):
    def test_rates_smooth_successes_and_use_historical_fallback(self):
        history = [row("one", "flights", 1, 0.5, 0.5), row("two", "retail", 0, 0.1, 0.2)]
        base = rates(history)
        self.assertEqual(base, {"flights": 2 / 3, "retail": 1 / 3, "all": 0.5})
        self.assertEqual(examples([row("x", "other", 1, 0.2, 0.3)], base)[0][3], (0.2, 0.3, 0.5))

    def test_restricted_menus_and_zero_cost_ties(self):
        calibration = [("x", "retail", 1, (0.5, 0.5, 0.5))]
        self.assertEqual(fit(calibration, {"gpt", "claude", "rate"}), (0, 0, 20))
        self.assertEqual(fit(calibration, {"gpt", "claude"}), (20, 0, 0))
        contrast = [("x", "retail", 1, (0.0, 1.0, 0.5)), ("y", "retail", 0, (1.0, 0.0, 0.5))]
        arms, name = choose_arms(contrast)
        self.assertEqual(arms["fitAll"], (0, 20, 0))
        self.assertEqual(name, "claudeWithRate")

    def test_held_labels_do_not_change_weights_or_history(self):
        first = [row("x", "retail", 1, 0.2, 0.8)]
        fit_rows = [row("y", "retail", 0, 0.1, 1.0)]
        held = [row("x", "retail", 0, 0.1, 1.0), row("z", "flights", 0, 0.2, 0.7)]
        a = evaluate(first, fit_rows, held)
        changed = [row("x", "retail", 1, 0.1, 1.0), row("z", "flights", 1, 0.2, 0.7)]
        b = evaluate(first, fit_rows, changed)
        for key in ("initialRates", "updatedRates", "weightsTwentieths", "selectedOneFamily"):
            self.assertEqual(a[key], b[key])
        self.assertEqual(a["initialRates"]["retail"], 2 / 3)
        self.assertEqual(a["updatedRates"]["retail"], 0.5)
        self.assertEqual(a["held"]["seen"]["items"], 1)
        self.assertEqual(a["held"]["unseen"]["items"], 1)
        self.assertNotEqual(a["held"]["all"]["brier"]["fitAll"], b["held"]["all"]["brier"]["fitAll"])
