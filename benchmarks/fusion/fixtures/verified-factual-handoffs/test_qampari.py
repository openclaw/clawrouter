import unittest

from qampari import arm_notes, evaluate, positive_docs, record_arm, split_docs
from synthesize import WRITER, validate_receipt


class ListEvidenceTests(unittest.TestCase):
    def test_credit_requires_both_label_and_in_source_alias(self):
        docs = {
            "S1": "Example: Mozart.",
            "S2": "This paragraph describes a different person.",
        }
        gold = {"S1": {"mozart", "wolfgang amadeus mozart"}}
        self.assertEqual(
            evaluate('{"S1":"MOZART","S2":null}', docs, gold), ({"S1"}, 0, 0)
        )
        self.assertEqual(
            evaluate('{"S1":"Wolfgang Amadeus Mozart","S2":"Mozart"}', docs, gold),
            (set(), 2, 0),
        )
        self.assertEqual(
            evaluate('{"S1":"Mozart","S1":"Mozart"}', docs, gold), (set(), 1, 1)
        )

    def test_passage_with_two_eligible_entities_cannot_be_an_exclusive_source(self):
        titles = ["Dawn", "Noon", "Dusk", "Midnight"]
        answers = [
            {
                "aid": t,
                "answer_text": t,
                "aliases": [],
                "proof": [
                    {"proof_text": f"The composer wrote the well known piece {t}."}
                ],
            }
            for t in titles
        ]
        row = {"qid": "example", "answer_list": answers}
        self.assertEqual(len(positive_docs(row)), 4)
        answers[0]["proof"][0]["proof_text"] += " The same composer also wrote Noon."
        self.assertEqual(positive_docs(row), {})

    def test_same_allowance_and_split_swap(self):
        docs = dict.fromkeys(["S4", "S2", "S1", "S3"])
        self.assertEqual(set(split_docs(docs, 0)) | set(split_docs(docs, 1)), set(docs))
        self.assertFalse(set(split_docs(docs, 0)) & set(split_docs(docs, 1)))
        for i in range(2):
            family, reads = arm_notes(i)["mixed_shards"]
            self.assertEqual(family, "qwen")
            self.assertEqual(
                [(k[1], k[2]) for k in reads],
                [("qwen", 0), ("llama", 1)] if i == 0 else [("llama", 0), ("qwen", 1)],
            )

    def test_complete_list_requires_no_wrong_entries(self):
        case = {}
        record_arm(
            {}, case, {"S1": {"x"}}, "union", [({"S1"}, 0, 0), (set(), 1, 0)], []
        )
        self.assertFalse(case["union"]["complete"])
        self.assertEqual(case["union"]["wrong"], 1)

    def test_older_receipt_needs_no_clock(self):
        row = {"model": WRITER, "answer": "{}", "prompt_tokens": 1, "output_tokens": 2}
        validate_receipt(row)
        with self.assertRaises(ValueError):
            validate_receipt(row | {"elapsed_ns": -1})
