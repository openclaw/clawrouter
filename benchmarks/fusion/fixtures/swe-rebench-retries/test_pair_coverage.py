from fractions import Fraction
import unittest

from pair_coverage import issue_rates, summarize


class CoverageTest(unittest.TestCase):
    def test_same_model_draws_use_distinct_indices(self):
        row = issue_rates([True] + [False] * 4, [True] * 5)
        rates, thresholds = summarize([row])
        self.assertEqual(rates["two_opus"], Fraction(2, 5))
        self.assertEqual(rates["mixed"], 1)
        self.assertEqual(thresholds["two_opus"], Fraction(1, 4))

    def test_equal_issue_weight_and_no_discordance(self):
        a = issue_rates([False] * 5, [False] * 5)
        b = issue_rates([True] * 5, [True] * 5)
        rates, thresholds = summarize([a, b])
        self.assertEqual(rates["both"], Fraction(1, 2))
        self.assertIsNone(thresholds["opus"])
