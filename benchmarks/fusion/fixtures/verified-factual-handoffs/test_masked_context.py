import json
import unittest
from types import SimpleNamespace

from local_receipts import key
from masked_context import HIDDEN, build_row, context_view, evidence_winner, score


def packet():
    return {
        "mention": "Ann",
        "before": "Ann   Arbor hosted the annual violin recital.",
        "after": "ANN watched Ann (Ohio).",
        "candidates": [
            {"id": "uri-a", "title": "Ann Arbor", "description": "ANN ARBOR violin"},
            {"id": "uri-b", "title": "Ann (Ohio)", "description": "Ann poet"},
            {"id": "uri-c", "title": "Other", "description": "Ann   POET"},
        ],
    }


class MaskedContextTests(unittest.TestCase):
    def test_mask_preserves_context_but_scrubs_full_surfaces_and_prompt_ids(self):
        p = packet()
        view = context_view(p)
        self.assertEqual(view["before"], "[?] hosted the annual violin recital.")
        self.assertEqual(view["after"], "[?] watched [?].")
        self.assertEqual(view["candidates"][0]["description"], "[?] violin")
        row = build_row("p", None, p)
        self.assertEqual(row.winner, "uri-a")
        self.assertEqual(row.ambiguous, {"uri-b", "uri-c"})
        for family in ("llama", "qwen"):
            req, mapping = row.stages["masked_" + family]
            self.assertEqual(mapping, {"C1": "uri-c", "C2": "uri-b", "C3": "uri-a"})
            self.assertEqual(mapping, row.stages["named_" + family][1])
            content = req["messages"][1]["content"]
            data = json.loads(content)
            self.assertNotIn("uri-", content)
            self.assertEqual(data["marked_mention"], HIDDEN)
            self.assertTrue(
                all(c["title"] == HIDDEN for c in data["candidates"].values())
            )
        self.assertEqual(p["candidates"][0]["title"], "Ann Arbor")

    def test_shared_words_repetitions_and_equal_positive_scores_do_not_break_ties(self):
        view = {
            "before": "solo solo harp choir",
            "after": "",
            "candidates": [
                {"id": "a", "description": "solo choir"},
                {"id": "b", "description": "harp choir"},
            ],
        }
        for before, expected in (
            ("choir", None),
            (view["before"], None),
            ("harp", "b"),
        ):
            self.assertEqual(evidence_winner({**view, "before": before}), expected)

    def test_duplicate_choice_falls_back_and_only_dispatched_reads_are_charged(self):
        case = SimpleNamespace(name="Ann", kind="Top", gold="uri-a")
        row = build_row("p", case, packet())

        def run(label):
            records = {
                key(req): {
                    "model": req["model"],
                    "answer": json.dumps(
                        {"choice": label if arm == "masked_qwen" else "C2"}
                    ),
                    "stop": "stop",
                    "prompt_tokens": 4,
                    "output_tokens": 2,
                    "elapsed_ns": 7,
                }
                for arm, (req, _) in row.stages.items()
            }
            return score([row], records)

        for label, expected in (("C3", (1, 0, 1)), ("C1", (0, 1, 2))):
            result = run(label)
            r = result["routes"]["masked_mixed"]
            self.assertEqual((r["correct"], r["dense_reads"], r["calls"]), expected)
            self.assertEqual(r["tokens"], 6 * r["calls"])
            self.assertEqual(result["routes"]["masked_qwen"]["invalid"], label == "C1")
            self.assertEqual(result["routes"]["evidence_only_gate"]["calls"], 0)
        row.winner = None
        r = run("C3")["routes"]["masked_mixed"]
        self.assertEqual((r["correct"], r["dense_reads"], r["calls"]), (0, 1, 1))
