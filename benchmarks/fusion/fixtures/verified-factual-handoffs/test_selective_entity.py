import unittest
from dataclasses import replace

from selective_entity import (
    Decision,
    answered,
    bootstrap,
    counts,
    priority,
    summarize,
    transfer,
)
from shadowlink import make_case
from test_contextual_entity import example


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

    def test_transfer_counts_only_the_escalated_read(self):
        c = make_case("Top", *example())
        alternative = next(uri for uri in c.options if uri != c.gold)
        tags = [("llama", False), ("llama", True), ("qwen", True)]
        receipt = {
            "prompt_tokens": 10,
            "output_tokens": 1,
            "elapsed_ns": 2,
            "stop": "stop",
        }
        batch = {}
        for i, choices in enumerate(
            ((c.gold, alternative, alternative), (alternative, alternative, c.gold))
        ):
            for tag, choice in zip(tags, choices, strict=True):
                batch[tag, i] = (choice, receipt)
        result = transfer([c, c], batch, tags, "vsm")
        self.assertEqual(result["metrics"]["cross"]["calls"], 3)
        self.assertEqual(result["metrics"]["cross"]["tokens"], 33)
        self.assertEqual(
            result["cross_vs"]["same"],
            {
                "wins": 1,
                "losses": 0,
                "names_gained": 1,
                "names_lost": 0,
                "names_tied": 0,
            },
        )

    def test_identical_signals_have_zero_cluster_delta(self):
        rows = [replace(r, cross=r.same) for r in self.rows]
        self.assertEqual(bootstrap(rows, 32), [0, 0])
        with self.assertRaises(ValueError):
            bootstrap(rows[:3])
