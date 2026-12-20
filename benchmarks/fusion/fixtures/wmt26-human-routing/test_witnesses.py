import unittest

from replay import consensus
from witnesses import bounded_choice, candidate_signals, choice, fit_slope, plan


class WitnessTests(unittest.TestCase):
    def test_restricting_output_does_not_remove_witness_evidence(self):
        rank = ["a", "b", "c", "d"]
        texts = {"a": "completely unrelated", "b": "green sky", "c": "green skies", "d": "green skies"}
        three, four, utilities = candidate_signals(texts, rank)
        self.assertGreater(three, 0)
        self.assertGreater(four, 0)
        self.assertEqual(choice(dict(first="a", second="b"), four), "b")
        self.assertEqual(max(rank, key=utilities.get), "c")
        self.assertEqual(max(rank, key=utilities.get), consensus({m: {"text": t} for m, t in texts.items()}, rank))
        self.assertEqual(choice(dict(first="a", second="b"), 0), "a")

    def test_one_witness_and_two_witness_margins_are_distinct(self):
        rank = ["a", "b", "c", "d"]
        texts = dict(a="blue", b="orange", c="orange", d="blue")
        one, both, _ = candidate_signals(texts, rank)
        self.assertGreater(one, 0)
        self.assertEqual(both, 0)

    def test_slope_fits_residual_over_direction_prior_and_ignores_negative_evidence(self):
        dev = [dict(answers=dict(a=dict(score=60), b=dict(score=70)))]
        signal = dict(first="a", second="b", offset=-5, four=.5)
        self.assertEqual(fit_slope(dev, [signal], "four"), 30)
        self.assertEqual(fit_slope(dev, [{**signal, "four": -.5}], "four"), 0)
        self.assertEqual(fit_slope(dev, [{**signal, "four": 0}], "four"), 0)

    def test_plan_elides_only_provably_irrelevant_calls(self):
        rank = ["a", "b", "c", "d"]
        priors = {"rank": rank, "global": dict(a=75, b=70, c=0, d=0), "directions": {}}
        slopes = dict(three=6, four=5)
        self.assertEqual(plan(priors, slopes, "unknown", "four"), ["a"])
        self.assertEqual(bounded_choice(["a"], priors["global"], 5, {}), "a")
        three = plan(priors, slopes, "unknown", "three")
        self.assertEqual(three, rank[:3])
        self.assertEqual(bounded_choice(three, priors["global"], 6, dict(a="a", b="b", c="b")), "b")
