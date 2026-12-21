import json
import unittest
from unittest.mock import Mock

from qampari import (
    arm_notes,
    direct_opportunity,
    evaluate,
    grounded_fill,
    native_batch,
    positive_docs,
    record_arm,
    request,
    split_docs,
)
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

    def test_native_writer_routes_only_the_supplied_notes_and_sources(self):
        journal = Mock(done={})
        journal.ask.side_effect = lambda r: r
        item = request(
            "writer",
            "Who wrote it?",
            {"S1": "A sample."},
            320,
            [{"model": "reader", "answer": "draft note"}],
        )
        forwarded = native_batch([("full", item)], journal)["full"]
        self.assertEqual(forwarded["options"]["num_predict"], 320)
        self.assertEqual(
            [m["role"] for m in forwarded["messages"]], ["system", "user", "user"]
        )
        self.assertIn("BEGIN ADVISER 1 (reader)", forwarded["messages"][1]["content"])
        self.assertEqual(
            json.loads(forwarded["messages"][-1]["content"]),
            {"question": "Who wrote it?", "sources": {"S1": "A sample."}},
        )
        self.assertEqual(forwarded["format"], "json")

    def test_fill_keeps_existing_answers_and_never_reads_gold(self):
        docs = {"S1": "Pick Alpha.", "S2": "Then Beta.", "S3": "Try Gamma."}
        lead = '{"S1":"first","S2":null}'
        other = '{"S1":"Alpha","S2":"Beta","S3":"Delta","S9":"bogus"}'
        self.assertEqual(
            json.loads(grounded_fill(lead, other, docs)), {"S1": "first", "S2": "Beta"}
        )
        self.assertEqual(grounded_fill("broken", other, docs), "broken")
        self.assertEqual(grounded_fill(lead, "broken", docs), lead)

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

    def test_complete_opportunity_distinguishes_removing_extra_items(self):
        gold = ["S1", "S2"]
        rows = []
        for a, b in ((["S1"], ["S2"]), (gold, [])):
            rows.append(
                {
                    "gold_sources": gold,
                    "outcomes": {
                        "qwen_direct": {"correct_sources": a, "complete": False},
                        "llama_direct": {"correct_sources": b, "complete": False},
                    },
                }
            )
        counts = direct_opportunity(rows)
        self.assertEqual(counts["union_has_all_facts_ignoring_extras"], 2)
        self.assertEqual(counts["requires_facts_from_both"], 1)
        self.assertEqual(counts["either_whole_answer_complete"], 0)

    def test_older_receipt_needs_no_clock(self):
        row = {"model": WRITER, "answer": "{}", "prompt_tokens": 1, "output_tokens": 2}
        validate_receipt(row)
        with self.assertRaises(ValueError):
            validate_receipt(row | {"elapsed_ns": -1})
