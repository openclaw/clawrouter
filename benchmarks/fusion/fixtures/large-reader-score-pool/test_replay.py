import math
import unittest

from replay import decisions, fit, labels, readings, report


class ScorePoolTests(unittest.TestCase):
    def test_score_pool_preserves_second_choices_and_model_order_breaks_vote_ties(self):
        # A and B split four first choices. C is a close second for every reader.
        a = list(map(math.log, (0.51, 0.01, 0.47, 0.01)))
        b = list(map(math.log, (0.01, 0.51, 0.47, 0.01)))
        result = decisions([b, a, b, a])
        self.assertEqual(result["plurality"], 1)
        self.assertEqual(result["soft_pool"], 2)
        self.assertEqual(result["rank_pool"], 0)
        stats = report([(2, [b, a, b, a], 2)])
        self.assertEqual(stats["correct_outside_all_first_choices"], 2)
        self.assertEqual(stats["soft_pool_vs"]["mixtral"]["rescued"], 2)
        self.assertEqual(report([(2, [b, a, b, a], 2)], unique=True)["items"], 1)

    def test_fit_ignores_duplicate_weight_and_prefers_reliable_reader(self):
        right = [-0.01, -5, -6, -7]
        wrong = [-5, -0.01, -6, -7]
        row = (0, [right, wrong, wrong, wrong], 1)
        self.assertEqual(fit([row])["weighted"], (10, 0, 0, 0))
        self.assertEqual(fit([row]), fit([(row[0], row[1], 77)]))

    def test_equal_brier_prefers_one_reader_then_fixed_family_order(self):
        same = [-1, -2, -3, -4]
        self.assertEqual(fit([(0, [same] * 4, 1)])["weighted"], (10, 0, 0, 0))

    def test_source_join_checks_native_decision_duplicate_scores_and_multiplicity(self):
        ref = {
            "question": "Example?",
            "choices": list("WXYZ"),
            "answer": 1,
            "subject": "s",
        }
        truth, inventory = labels([ref, ref], "s")
        ex = "Example?\nA. W\nB. X\nC. Y\nD. Z\nAnswer:"
        row = {
            "example": ex,
            "full_prompt": "context\n" + ex,
            "cont_tokens": [[7], [8], [9], [10]],
            "num_asked_few_shots": 5,
            "num_effective_few_shots": 5,
            "truncated": [0] * 4,
            "predictions": [-2, -1, -3, -4],
            "acc": "1.0",
            "gold": "1",
        }
        self.assertEqual(len(readings([row, row], truth, inventory)), 1)
        with self.assertRaisesRegex(ValueError, "decision"):
            readings([row, {**row, "acc": "0.0"}], truth, inventory)
        with self.assertRaisesRegex(ValueError, "inconsistent evidence"):
            readings([row, {**row, "predictions": [-4, -1, -3, -4]}], truth, inventory)
        with self.assertRaisesRegex(ValueError, "inventory"):
            readings([row], truth, inventory)
