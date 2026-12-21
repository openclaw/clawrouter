import itertools
import unittest
from dataclasses import replace

from budgeted_shortlist import Features, observable, random_tail, schedule
from shadowlink import make_case
from test_contextual_entity import example


class BudgetedShortlistTests(unittest.TestCase):
    def test_visible_features_do_not_observe_the_label(self):
        c = make_case("Top", *example())
        for prediction in (None, *c.options):
            self.assertEqual(
                observable(c, prediction),
                observable(replace(c, kind="Shadow", gold="held-out"), prediction),
            )
        self.assertEqual(observable(c, None).bucket, "invalid")

    def test_quota_and_ties(self):
        x = [Features(1, True, 0.1, t) for t in "cba"]
        self.assertEqual(schedule(x, [1, 0, 1], 1), {2})
        self.assertEqual(schedule(x, [1, 0, 1], 2), {2, 0})
        with self.assertRaises(ValueError):
            schedule(x, [0, 0, 0], 4)

    def test_uniform_expectation_tail_matches_all_subsets(self):
        gains = [1, -1, 0, 1, 0]
        for q in range(6):
            scores = [sum(s) for s in itertools.combinations(gains, q)]
            for target in range(-1, 4):
                self.assertAlmostEqual(
                    random_tail(gains, q, target),
                    sum(s >= target for s in scores) / len(scores),
                )

    def test_public_batch_plan_handles_invalids_and_stable_ties(self):
        from plan_shortlist_batch import plan

        ranking = list("abcdefgh")
        rows = [
            {"id": i, "ranking": ranking, "proposal": p}
            for i, p in (("a", "a"), ("z", None), ("x", "unknown"), ("w", "b"))
        ]
        self.assertEqual(plan(rows[::-1], 3), ["x", "z", "w"])
        self.assertEqual(plan(rows, 0), [])
        for bad in (
            [rows[0], rows[0]],
            [{"id": "x", "ranking": ranking}],
            [dict(rows[0], ranking=["a"] * 8)],
            [dict(rows[0], proposal=False)],
        ):
            with self.assertRaises(ValueError):
                plan(bad, 1)

    def test_pair_outcome_distinguishes_shared_errors_from_recoverable_ones(self):
        from budgeted_shortlist import pair_outcome

        rows = [
            ("g", "g", "both_correct"),
            ("g", None, "only_qwen_correct"),
            (None, "g", "only_llama_correct"),
            ("a", "a", "same_wrong_entity"),
            ("a", "b", "different_wrong_entities"),
            ("a", None, "both_wrong_with_invalid"),
            (None, None, "both_wrong_with_invalid"),
        ]
        for a, b, outcome in rows:
            self.assertEqual(pair_outcome(a, b, "g"), outcome)
