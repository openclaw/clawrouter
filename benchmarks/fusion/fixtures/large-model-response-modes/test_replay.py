import unittest
from fractions import Fraction

from replay import ARMS, blind_mixture, expected, multiple_answers, question_key


class ResponseModeReplay(unittest.TestCase):
    def test_pairing_preserves_content_and_removes_only_prompted_suffix(self):
        self.assertEqual(
            question_key("A?\n(B)", ARMS[0]),
            question_key("  A?   (B)\nLet's think step by step.", ARMS[1]),
        )
        self.assertNotEqual(question_key("A?", ARMS[0]), question_key("a?", ARMS[0]))
        with self.assertRaises(ValueError):
            question_key("A? Let's think step by step. (B)", ARMS[1])

    def test_multiple_mentions_are_separate_from_the_grade(self):
        self.assertTrue(multiple_answers("boolq", "False? No, true."))
        self.assertFalse(multiple_answers("boolq", "Truest."))
        self.assertTrue(multiple_answers("commonsense_qa", "Compare (A) with (E)."))
        self.assertFalse(multiple_answers("hellaswag", "Compare (A) with (E)."))

    def test_task_blind_budget_allows_fractional_mixture_and_dominated_single(self):
        def route(cost, correct):
            return {
                "tokens": cost,
                "correct": correct,
                "per_task": {"x": {"correct": correct, "of": 10}},
            }

        routes = {arm: route(25, 1) for arm in ARMS}
        routes[ARMS[0]] = route(10, 4)
        routes[ARMS[1]] = route(30, 10)
        routes["family_and_mode"] = route(15, 7)
        mix = blind_mixture(routes)
        self.assertEqual(mix, {ARMS[0]: Fraction(3, 4), ARMS[1]: Fraction(1, 4)})
        self.assertEqual(expected(mix, routes)["expected_correct"], 5.5)
        self.assertEqual(expected(mix, routes)["expected_tokens"], 15)
        routes[ARMS[2]] = route(13, 10)
        self.assertEqual(blind_mixture(routes), {ARMS[2]: 1})
        routes["family_and_mode"] = route(8, 5)
        self.assertIsNone(blind_mixture(routes))
