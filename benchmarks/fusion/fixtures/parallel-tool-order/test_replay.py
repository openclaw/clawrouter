import copy
import unittest

from replay import declaration_order, exact, read_pairs, replay


class ToolOrderTests(unittest.TestCase):
    def test_frozen_results(self):
        scores = replay(read_pairs())
        for (panel, model), direct in {
            ("initial", "large"): 23, ("transfer", "large"): 22,
            ("initial", "peer"): 19, ("transfer", "peer"): 19,
        }.items():
            self.assertEqual(scores[panel][model], {
                "requests": 32, "reordered": 16, "direct": direct,
                "declaration_order": 32, "rescues": 32 - direct, "harms": 0,
            })

    def test_duplicate_reply_is_ambiguous(self):
        original = read_pairs()[0]["messages"]
        with self.assertRaisesRegex(ValueError, "do not match"):
            declaration_order([*original[:2], original[2], original[2]])

    def test_outcome_is_bound_to_wire(self):
        pair = copy.deepcopy(read_pairs()[0])
        pair["attempts"]["large"]["AB"] = pair["attempts"]["large"]["BA"]
        with self.assertRaisesRegex(ValueError, "binding mismatch"):
            replay([pair])

    def test_grade_requires_two_numeric_answers(self):
        expected = {"A": 1, "B": 2}
        for invalid in ({"A": True, "B": 2}, {"A": 1}, {"A": 1, "B": 2, "C": 3}):
            self.assertFalse(exact(invalid, expected))


if __name__ == "__main__":
    unittest.main()
