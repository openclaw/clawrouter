import math
import unittest

from hellaswag import MODELS, clean, margin, mix, native_options, routes, summarize


class ContinuationStudyTests(unittest.TestCase):
    def test_decode_removes_only_the_scoring_separator(self):
        row = {"cont_tokens": [[1], [2]]}
        for model in ("qwen", "dbrx", "mixtral"):
            prefix = "" if model == "mixtral" else " "

            def decode(ids, prefix=prefix):
                return prefix + (" example " if ids == [1] else "other")

            self.assertEqual(
                native_options(model, row, {model: decode}), [" example ", "other"]
            )
        self.assertEqual(clean("[title] example [tag]"), " example ")

    def test_margin_and_pool_do_not_need_the_gold_label(self):
        self.assertEqual(margin([-0.3, -0.2, -0.2, -0.8]), 0)
        a = list(map(math.log, [0.51, 0.01, 0.47, 0.01]))
        b = list(map(math.log, [0.01, 0.51, 0.47, 0.01]))
        self.assertEqual(mix([a, b, a, b], (3, 5, 2, 0)), 2)
        readers = {
            m: {"raw": v, "normalized": v}
            for m, v in zip(MODELS, [a, b, a, b], strict=True)
        }
        ans, called = routes({"readers": readers})
        self.assertFalse(called)
        self.assertEqual(ans["cascade"], ans["mixtral"])

    def test_costs_and_distinct_contributor_oracles(self):
        item = {"gold": 0, "source": "one"}
        answers = {m: 1 for m in MODELS} | {"falcon": 0, "cascade": 0, "weighted": 0}
        r = summarize([(item, answers, True)])
        self.assertEqual(r["cascade_reads"], {"mixtral": 1, "qwen": 1, "dbrx": 1})
        self.assertEqual(r["gated_pair_reads"], 2)
        self.assertEqual(r["paired"]["cascade_vs_mixtral"]["rescued"], 1)
        self.assertEqual(
            r["weighted_correct_outside_three_contributing_normalized_winners"], 1
        )
        self.assertEqual(r["weighted_correct_outside_all_four_normalized_winners"], 0)
