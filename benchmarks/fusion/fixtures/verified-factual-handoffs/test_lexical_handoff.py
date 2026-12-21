import unittest

from lexical_handoff_transfer import plans_for, prepare
from local_receipts import key
from resolve_entity import planned, resolve
from retrieval_width import menu_request
from test_retrieval_width import wide_example


class LexicalHandoffTests(unittest.TestCase):
    def test_widened_read_matches_original_dense_twelve(self):
        c = wide_example()
        plans = plans_for(c)
        full, stages = plans["lexical_handoff"]
        self.assertEqual(stages, [menu_request(c, "llama", full["ranking"], 12)])
        value, receipts = resolve(
            full,
            "lexical_handoff",
            stages,
            lambda _: {"answer": '{"choice":"C10"}', "stop": "stop"},
        )
        self.assertEqual((value, len(receipts)), (stages[0][1]["C10"], 1))

    def test_boundary_and_handoff_without_explicit_preferred(self):
        plans = plans_for(wide_example())
        full = dict(plans["lexical_handoff"][0])
        del full["preferred"]
        ranking = full["ranking"]
        for index in (0, 7, 8, 11, 12):
            p = {**full, "lexical_winners": [ranking[0], ranking[index]]}
            stages = planned(p, "lexical_handoff")
            if index in (8, 11):
                self.assertEqual(len(stages[0][1]), 12)
                continue
            self.assertEqual(stages, plans["qwen_handoff"][1])
            label = next(k for k, v in stages[0][1].items() if v == ranking[0])
            for first, expected in ((label, ranking[0]), ("bad", None)):
                replies = iter(
                    [
                        {"answer": '{"choice":"' + first + '"}', "stop": "stop"},
                        {"answer": "invalid", "stop": "length"},
                    ]
                )
                chosen, used = resolve(
                    p,
                    "lexical_handoff",
                    stages,
                    lambda _, replies=replies: next(replies),
                )
                self.assertEqual(
                    (chosen, len(used)), (expected, 1 if first == label else 2)
                )

    def test_only_predetermined_wide_requests_can_be_acquired(self):
        c = wide_example()
        plans = plans_for(c)
        prior = {}
        for req, _ in plans["qwen_handoff"][1]:
            prior[key(req)] = {
                "model": req["model"],
                "answer": "",
                "stop": "stop",
                "prompt_tokens": 1,
                "output_tokens": 1,
                "elapsed_ns": 1,
            }
        _, missing = prepare({"confirmation_critique": ([c], prior)})
        self.assertEqual(list(missing), [key(plans["lexical_width"][1][0][0])])
        with self.assertRaisesRegex(ValueError, "baseline"):
            prepare({"development": ([c], prior)})
        prior.pop(next(iter(prior)))
        with self.assertRaisesRegex(ValueError, "baseline"):
            prepare({"confirmation_serving": ([c], prior)})
