import unittest
from dataclasses import replace

from selective_entity import Decision, answered, bootstrap, counts, priority, summarize


class SelectiveEntityTest(unittest.TestCase):
    def setUp(self):
        self.rows = [
            Decision("a", True, 1, True, False, False),
            Decision("b", True, 2, False, True, True),
            Decision("c", True, 0, True, True, True),
            Decision("d", False, 3, False, False, False),
        ]

    def test_ranking_never_observes_correctness(self):
        for r in self.rows:
            for arm in ("archive_support", "same", "cross"):
                self.assertEqual(
                    priority(r, arm), priority(replace(r, correct=not r.correct), arm)
                )
        self.assertEqual(answered(self.rows, "same", 50), {0, 2})
        self.assertEqual(answered(self.rows, "cross", 50), {1, 2})

    def test_deferral_counts_both_kinds_of_withheld_answer(self):
        n = counts(self.rows, {0, 2})
        self.assertEqual(
            [n[k] for k in ("correct", "wrong", "correct_withheld", "wrong_withheld")],
            [1, 1, 1, 0],
        )
        self.assertEqual(n["invalid_withheld"], 1)
        result = summarize(self.rows)
        self.assertEqual(
            result["fixed_quota"][100]["arms"]["cross"]["invalid_selected"], 1
        )
        self.assertEqual(
            result["fixed_quota"][50]["names"],
            {"cross_gains": 1, "cross_losses": 0, "ties": 1},
        )
        self.assertEqual(
            result["fixed_quota"][50]["matched_sets"]["only_cross_correct"], 1
        )
        self.assertEqual(result["accept_on_agreement"]["cross"]["wrong"], 0)

    def test_identical_signals_have_zero_cluster_delta(self):
        rows = [replace(r, cross=r.same) for r in self.rows]
        self.assertEqual(bootstrap(rows, 32), [0, 0])
        with self.assertRaises(ValueError):
            bootstrap(rows[:3])
