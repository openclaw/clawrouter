import unittest

from retrieval_coverage import (
    PassageIndex,
    coverage,
    fused_rank,
    parse_rewrite,
    rewrite_request,
)


class RetrievalCoverageTests(unittest.TestCase):
    def test_index_uses_texts_once_with_deterministic_ties_and_rare_terms(self):
        index = PassageIndex(
            ["North river", "South river", "City music", "North river"]
        )
        self.assertEqual(len(index.texts), 3)
        self.assertEqual(index.retrieve("unseen"), [])
        self.assertEqual(len(index.retrieve("South")), 1)
        self.assertEqual(index.rare_query("unknown river South North"), "north south")
        self.assertEqual(index.texts[index.retrieve("North river")[0]], "North river")

    def test_rank_fusion_keeps_shared_passages_and_stable_ties(self):
        self.assertEqual(fused_rank([[1, 0, 2], [2, 0, 1]]), [1, 2, 0])
        self.assertEqual(fused_rank([[2, 0], [1, 0]]), [0, 1, 2])

    def test_rewrite_only_sees_question_and_invalid_responses_abstain(self):
        req = rewrite_request("reader", "What plays did North Hall produce?")
        self.assertEqual(
            req["messages"][1]["content"],
            '{"question": "What plays did North Hall produce?"}',
        )
        self.assertEqual(
            parse_rewrite('{"query":"North Hall theatre productions"}'),
            "North Hall theatre productions",
        )
        for invalid in (
            '{"query":""}',
            '{"query":0}',
            '{"query":"x","query":"y"}',
            "{}",
            "[]",
        ):
            self.assertIsNone(parse_rewrite(invalid))

    def test_alternate_annotated_proof_credits_one_entity_once(self):
        row = {
            "answer_list": [
                {
                    "aid": "one",
                    "answer_text": "Lake",
                    "aliases": ["Lacus"],
                    "proof": [{"proof_text": "Lake one"}, {"proof_text": "Lacus two"}],
                },
                {
                    "aid": "two",
                    "answer_text": "Wood",
                    "aliases": [],
                    "proof": [{"proof_text": "unrelated passage"}],
                },
            ]
        }
        actual = coverage(
            row,
            ["Lacus two", "unrelated passage", "Wood elsewhere"],
            {"S1": "Lake one", "S2": "Wood passage"},
            {"S1", "S2"},
        )
        self.assertEqual(actual, {"selected_proofs": 0, "covered_entities": ["one"]})
