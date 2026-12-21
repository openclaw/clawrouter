import unittest

from arc_transfer import join_reader, official
from replay import decisions


class ARCTransferTests(unittest.TestCase):
    def test_preserves_three_and_five_option_pools(self):
        for n in (3, 5):
            v = [-8] * (n - 1) + [-0.1]
            self.assertEqual(decisions([v] * 4)["soft_pool"], n - 1)

    def test_same_question_can_have_different_ordered_menus(self):
        def ref(opts, gold):
            return {
                "question": "Pick one.",
                "choices": {"text": opts, "label": ["A", "B", "C"]},
                "answerKey": gold,
            }

        items = ["x", "abcdefghij", "z"]
        truth = official([ref(items, "B"), ref(items[::-1], "B")])

        def record(opts):
            return {
                "example": "Question: Pick one.\nAnswer:",
                "full_prompt": "prefix Question: Pick one.\nAnswer:",
                "choices": repr(opts),
                "num_asked_few_shots": "25",
                "num_effective_few_shots": "25",
                "truncated": "[0,0,0]",
                "predictions": "[-1,-2,-3]",
                "gold": "1",
                "acc": "0.0",
                "acc_norm": "1.0",
            }

        rows = [record(items), record(items[::-1])]
        self.assertEqual(len(join_reader(rows, truth, None)), 2)
        with self.assertRaisesRegex(ValueError, "normalized"):
            join_reader([{**rows[0], "acc_norm": "0.0"}, rows[1]], truth, None)
        with self.assertRaisesRegex(ValueError, "incomplete"):
            join_reader(rows[:1], truth, None)
