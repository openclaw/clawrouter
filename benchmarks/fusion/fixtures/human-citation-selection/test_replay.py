import unittest
from fractions import Fraction

from replay import ROLES, answer_text, choose, evaluate, support


class CitationSelectionTests(unittest.TestCase):
    def test_equal_automatic_support_keeps_first(self):
        scores = {"direct": Fraction(1, 3), "vicuna": Fraction(2, 6)}
        self.assertEqual(choose(("direct", "vicuna"), scores), "direct")
        self.assertEqual(support([]), 0)
        with self.assertRaises(ValueError):
            support([2])

    def test_join_ignores_citation_markers_and_preserves_numbers(self):
        self.assertEqual(answer_text("July 10 [1][2]."), "July 10.")
        self.assertNotEqual(answer_text("July 11[1]."), "July 10.")

    def test_excluded_utility_does_not_exclude_support(self):
        a = {role: (1, 0, 5) for role in ROLES}
        b = a | {"direct": (0, 1, 1), "vicuna": (1, 0, None)}
        support_panel = evaluate([a, b], 1)
        self.assertEqual(support_panel["questions"], 2)
        diff = support_panel["selection"]["two_families"]["versus_direct"]
        self.assertEqual((diff["wins"], diff["ties"], diff["losses"]), (0, 1, 1))
        self.assertEqual(evaluate([a, b], 2)["questions"], 1)
