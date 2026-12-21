import json
import unittest
from types import SimpleNamespace

from contextual_entity import request
from resolve_entity import planned, resolve, run
from shadowlink import make_case, title
from synthesize import key
from test_contextual_entity import example


class ResolveEntityTest(unittest.TestCase):
    def setUp(self):
        raw, scores = example()
        self.case = make_case("Top", raw, scores)
        self.p = {
            "before": self.case.before,
            "mention": self.case.mention,
            "after": self.case.after,
            "preferred": self.case.gold,
            "candidates": [
                {
                    "id": u,
                    "title": title(u),
                    "description": "A supplied short description.",
                }
                for u in self.case.options
            ],
        }

    def test_title_only_requests_match_the_baseline(self):
        first, second = planned(self.p, "cross_titles")
        self.assertEqual(first, request(self.case, "llama", False))
        self.assertEqual(second, request(self.case, "qwen", True))
        a, b = planned(self.p, "same_cards")
        self.assertEqual(a, first)
        self.assertEqual(b[1], second[1])
        data = json.loads(b[0]["messages"][1]["content"])
        self.assertNotIn("preferred", data)
        self.assertNotIn(self.case.gold, str(data))
        self.assertEqual(
            data["candidates"]["C1"]["description"], "A supplied short description."
        )

    def test_fast_path_and_disagreement(self):
        stages = planned(self.p, "cross_cards")

        def ask(req):
            return {"answer": '{"choice":"C1"}', "stop": "stop"}

        preferred = stages[0][1]["C1"]
        result, charged = resolve(
            {**self.p, "preferred": preferred}, "cross_cards", stages, ask
        )
        self.assertEqual((result, len(charged)), (preferred, 1))
        alternative = stages[0][1]["C2"]
        result, charged = resolve(
            {**self.p, "preferred": alternative}, "cross_cards", stages, ask
        )
        self.assertEqual((result, len(charged)), (alternative, 2))
        answers = iter([ask(None), {"answer": "", "stop": "length"}])
        result, _ = resolve(
            {**self.p, "preferred": alternative},
            "cross_cards",
            stages,
            lambda _: next(answers),
        )
        self.assertEqual(result, preferred)
        result, charged = resolve(
            {**self.p, "preferred": alternative},
            "cross_cards",
            stages,
            lambda _: {"answer": "invalid", "stop": "stop"},
        )
        self.assertEqual((result, len(charged)), (alternative, 2))

    def test_ranked_review_chooses_the_better_supported_valid_answer(self):
        p = {
            **self.p,
            "preferred": "a",
            "ranking": ["a", "b", "c"],
            "candidates": [{"id": x, "title": x} for x in ("a", "b", "c")],
        }
        stages = planned(p, "cross_ranked")
        replies = iter(
            [
                {"answer": '{"choice":"C2"}', "stop": "stop"},
                {"answer": '{"choice":"C1"}', "stop": "stop"},
            ]
        )
        candidate, used = resolve(p, "cross_ranked", stages, lambda _: next(replies))
        self.assertEqual((candidate, len(used)), ("b", 2))
        with self.assertRaisesRegex(ValueError, "ranking"):
            planned({**p, "ranking": ["a", "a", "c"]}, "cross_ranked")

    def test_shared_titles_require_distinguishing_descriptions(self):
        options = [
            {"id": "a", "title": "Union", "description": "Music group"},
            {"id": "b", "title": "Union", "description": "Public hall"},
        ]
        p = {**self.p, "preferred": "a", "candidates": options}
        with self.assertRaisesRegex(ValueError, "distinguishable"):
            planned(p, "same_titles")
        self.assertEqual(len(planned(p, "cards")), 1)

    def test_incomplete_journal_is_rejected_before_any_call(self):
        stages = planned(self.p, "same_cards")
        second_only = {key(stages[1][0]): {"answer": '{"choice":"C1"}', "stop": "stop"}}
        with self.assertRaisesRegex(ValueError, "missing the first"):
            run((self.p, "same_cards"), SimpleNamespace(done=second_only))

    def test_rejects_unusable_packets_before_inference(self):
        for p in (
            {**self.p, "preferred": "absent"},
            {**self.p, "candidates": [self.p["candidates"][0]] * 2},
            {**self.p, "before": "a" * 8200},
        ):
            with self.assertRaises(ValueError):
                planned(p, "cards")
