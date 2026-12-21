import unittest

from dense_transfer import align, gate, summarize, verify_observations
from local_labels import Case, key, stage


def case(q="Question?", opts=("west", "east", "south", "north")):
    return Case("item", "management", q, opts, 1, (3, 2, 1, 0), 1)


def row(c):
    return {
        "subject": c.subject,
        "question": c.question,
        "options": c.choices,
        "gold": ["B"],
        "answers": {
            "llama": "B",
            "medium": "C",
            "small": None,
            "claude": "D",
            "gpt": "B",
        },
    }


class DenseTransferTests(unittest.TestCase):
    def test_native_values_are_bound_to_the_frozen_study(self):
        with self.assertRaisesRegex(ValueError, "frozen study"):
            verify_observations({}, "0" * 64)

    def test_confidence_uses_emitted_answer_and_includes_boundary(self):
        self.assertFalse(gate(0, {0: 0.90, 1: 0.1}))
        self.assertTrue(gate(1, {0: 0.90, 1: 0.1}))
        self.assertTrue(gate(None, None))
        self.assertTrue(gate(2, None))

    def test_joins_require_order_gold_and_agreeing_duplicate_answers(self):
        c = case()
        r = row(c)
        pairs, joins = align([c], [r, r.copy()])
        self.assertEqual((len(pairs), joins["matched_duplicate_items"]), (1, 1))
        self.assertEqual(pairs[0][1]["405b"], 1)
        self.assertEqual(
            align([c], [dict(r, options=c.choices[::-1])])[1], {"unmatched": 1}
        )
        self.assertEqual(
            align([c], [dict(r, gold=["B", "C"])])[1], {"reference_mismatch": 1}
        )
        self.assertEqual(
            align([c], [r, dict(r, answers=dict(r["answers"], llama="A"))])[1],
            {"conflicting_duplicates": 1},
        )
        r = dict(r, question="  Question?")
        self.assertEqual(align([c], [r])[1], {"whitespace": 1})
        self.assertEqual(
            align([c], [r, dict(r, question="Question? ")])[1], {"ambiguous_menu": 1}
        )

    def test_same_escalations_and_invalid_peer_keeps_anchor(self):
        c = case()
        pairs, _ = align([c], [row(c)])
        receipts = {}
        for f in ("llama", "qwen"):
            for v in (0, 1):
                req, order = stage(c, f, v)
                receipts[key(req)] = {
                    "message_role": "assistant",
                    "projection": {
                        "kind": "incomplete",
                        "answer": "ABCD"[order.index(0)],
                    },
                }
        s = summarize(pairs, receipts)
        self.assertEqual(s["escalations"], 1)
        self.assertEqual(s["invalid_peer_fallback"]["gated_8b"], 1)
        self.assertEqual(s["correct"]["gated_405b"], 1)
        self.assertEqual(s["correct"]["gated_70b"], 0)
        self.assertEqual(
            s["logical_reads"]["gated_70b"], s["logical_reads"]["gated_405b"]
        )
        self.assertEqual(s["paired_405b_gate_vs"]["qwen"]["rescued"], 1)
