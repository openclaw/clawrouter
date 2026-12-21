import itertools
import unittest
from fractions import Fraction as F

from ranked_partners import MODELS, mass, rank, strict_threshold


class PartnersTest(unittest.TestCase):
    def test_masses_match_exhaustive_draws(self):
        for k, j in itertools.product(range(4), repeat=2):
            counts = {"a": k, "b": j}
            for other in ("a", "b"):
                choices = [
                    (x < k, y < counts[other])
                    for x, y in itertools.product(range(3), repeat=2)
                    if other != "a" or x != y
                ]
                exact = tuple(
                    F(sum(a + b == t for a, b in choices), len(choices)) for t in (2, 1)
                )
                self.assertEqual(mass("a", other, counts, 3), exact)

    def test_tie_order_and_thresholds(self):
        self.assertEqual(rank(dict.fromkeys(reversed(MODELS), 1)), list(MODELS))
        self.assertEqual(strict_threshold(F(1, 2), F(1, 2), F(3, 4)), "1/2")
        self.assertEqual(strict_threshold(F(3, 4), F(0), F(3, 4)), "unreachable")
        self.assertEqual(strict_threshold(F(1), F(0), F(3, 4)), "always")
