import unittest

from matched_peers import forward, predictions, summarize


def row(y, cm, cl, gm, gl):
    return (
        ("series", "day"),
        "yfinance",
        y,
        {("claude", 3): cm, ("claude", 2): cl, ("gpt", 3): gm, ("gpt", 2): gl},
    )


class MatchedPeersTests(unittest.TestCase):
    def test_peers_share_effort_and_medium_anchor_stays_fixed(self):
        r = row(0, 0.2, 0.4, 0.8, 0.6)
        self.assertEqual(
            predictions(r, "claude"), {"anchor": 0.2, "same": 0.4, "cross": 0.6}
        )
        self.assertEqual(
            predictions(r, "gpt"), {"anchor": 0.8, "same": 0.6, "cross": 0.4}
        )

    def test_frozen_weights_and_single_model_charging_on_zero(self):
        train = [row(0, 1, 1, 0, 0), row(1, 0, 0, 1, 1)]
        hold = [row(0, 0, 0, 1, 1)]
        weights, items = forward(train, hold, "claude")
        self.assertEqual(weights, {"same": 0, "cross": 10})
        self.assertEqual(forward(train, [row(1, 0, 0, 1, 1)], "claude")[0], weights)
        result = summarize(items)
        self.assertEqual(result["logical_forecasts"]["fit_same"], 1)
        self.assertEqual(result["logical_forecasts"]["fit_cross"], 2)
        self.assertEqual(result["logical_forecasts"]["low_cross"], 1)
        self.assertEqual(result["brier"]["fit_cross"], 0.25)
        self.assertEqual(result["paired"]["fit_cross_vs_fit_same"]["losses"], 1)
