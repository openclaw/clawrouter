import json
import unittest
from dataclasses import replace

from evidence_critique import CRITIQUE, collect, evaluate, metrics, parsed_review
from local_receipts import key
from test_label_example import receipt
from test_retrieval_width import wide_example


class EvidenceCritiqueTests(unittest.TestCase):
    def test_citation_is_literal_and_truncated_or_ambiguous_reviews_are_dropped(self):
        packet = {
            "before": "blackbird",
            "marked_mention": "bird",
            "after": "a red bird",
        }
        labels = {"C1": "first"}
        review = {
            "choice": "C1",
            "quote": "blackbird",
            "reason": "Matches the wording.",
        }
        ok = receipt("C1") | {"answer": json.dumps(review)}
        self.assertEqual(parsed_review(ok, labels, packet), (review, "accepted"))
        for change in (
            {"quote": "red fox"},
            {"choice": "C2"},
            {"reason": ""},
            {"extra": True},
        ):
            self.assertIsNone(
                parsed_review(
                    ok | {"answer": json.dumps(review | change)}, labels, packet
                )[0]
            )
        self.assertEqual(
            parsed_review(ok | {"stop": "length"}, labels, packet),
            (None, "incomplete_generation"),
        )
        self.assertIsNone(
            parsed_review(
                ok
                | {
                    "answer": '{"choice":"C1","choice":"C1","quote":"blackbird","reason":"x"}'
                },
                labels,
                packet,
            )[0]
        )

    def test_shared_fallback_uses_real_serving_cost_and_revision_can_correct_both(self):
        c = wide_example()
        rows = [
            {
                "anchor": ("wrong", receipt("C1")),
                "wide": ("wrong", receipt("C1")),
                "draft_only": ("wrong", receipt("C1")),
                ("llama", "review_status"): "invalid_json",
                ("qwen", "review_status"): "accepted",
                ("llama", "critique"): (None, receipt("C1")),
                ("qwen", "critique"): ({"choice": "C2"}, receipt("C1", "qwen")),
                ("qwen", "proposal"): "other",
                ("qwen", "revision"): (c.gold, receipt("C3")),
            },
            {"anchor": (c.gold, receipt("C1"))},
        ]
        out = metrics([c, c], rows)
        for arm, calls in (("anchor", 2), ("wide", 3), ("llama", 4), ("qwen", 4)):
            self.assertEqual(out["arms"][arm]["serving"]["calls"], calls)
        self.assertEqual(
            out["arms"]["qwen"]["outcomes"]["correct_outside_both_proposals"], 1
        )
        self.assertEqual(out["arms"]["llama"]["outcomes"]["invalid_reviews"], 1)
        self.assertEqual(out["comparisons"]["qwen_vs_llama"]["gained_correct"], 1)

    def test_unknown_cached_leg_rejected_without_acquisition(self):
        class Journal:
            def __init__(self):
                self.done = {"unreachable": {}}

            def ask(self, req):
                raise AssertionError("unexpected inference")

        with self.assertRaisesRegex(ValueError, "unreachable"):
            evaluate([wide_example()], Journal())

    def test_critics_receive_same_packet_without_gold_and_untouched_menu(self):
        c = replace(wide_example(), before="The channel broadcasts nightly.")
        asked = []

        def ask(req):
            asked.append(req)
            return receipt("invalid") | {"model": req["model"]}

        collect([c], ask)
        critiques = [r for r in asked if r["messages"][0]["content"] == CRITIQUE]
        self.assertEqual(len(critiques), 2)
        self.assertNotEqual(key(critiques[0]), key(critiques[1]))
        self.assertEqual(critiques[0]["messages"], critiques[1]["messages"])
        data = json.loads(critiques[0]["messages"][1]["content"])
        self.assertEqual(
            set(data), {"draft", "before", "after", "marked_mention", "candidates"}
        )
        self.assertIsNone(data["draft"])
        self.assertEqual(len(data["candidates"]), 12)
