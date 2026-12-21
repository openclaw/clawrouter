import json
import unittest

from asqa_slots import copyable, filled, parsed, request, score, study

DOCS = {
    "S1": {"title": "Production", "passage": "Filming began in 2000 in Los Angeles."},
    "S2": {"title": "Release", "passage": "The movie premiered in June 2001."},
}


class GroundedSlotsTests(unittest.TestCase):
    def test_grounding_is_per_document_and_preserves_numeric_boundaries(self):
        self.assertFalse(copyable("200", DOCS["S1"]["passage"]))
        for piece, source in (
            ("5", "-5"),
            ("5", "0.5%"),
            ("10", "10,000"),
            ("0.5", "0.5%"),
            ("5", "−.5"),
            ("5", "5mg"),
        ):
            self.assertFalse(copyable(piece, source))
            self.assertTrue(copyable(source, source))
        self.assertTrue(copyable("5", "0.5, then 5."))
        self.assertEqual(
            parsed('{"S1":"2001","S2":"2001"}', DOCS), {"S1": None, "S2": "2001"}
        )
        self.assertEqual(
            parsed('{"S2":"2001","S2":"2000"}', DOCS), {"S1": None, "S2": None}
        )
        self.assertEqual(
            filled({"S1": "2000", "S2": None}, {"S1": "Los Angeles", "S2": "2001"}),
            {"S1": "2000", "S2": "2001"},
        )
        self.assertEqual(score({"S1": "-.5"}, {"S1": [".5"]}), {"S1": False})

    def test_arbiter_and_reread_share_evidence_and_leave_aliases_hidden(self):
        a = request("reader", "When?", DOCS, review=True)
        b = request(
            "reader", "When?", DOCS, {"S1": ["2000", "Los Angeles"]}, review=True
        )
        self.assertEqual(a["format"], b["format"])
        self.assertEqual(a["messages"][0], b["messages"][0])
        fields = json.loads(b["messages"][1]["content"])
        fields.pop("anonymous_suggestions")
        self.assertEqual(fields, json.loads(a["messages"][1]["content"]))
        self.assertNotEqual(a, request("reader", "When?", DOCS))

    def test_real_call_counts_when_a_full_packet_needs_rereading(self):
        from synthesize import JUDGE, WRITER, key

        class Fake:
            def __init__(self):
                self.done = {}

            def ask(self, req):
                k = key(req)
                self.assert_fresh(k)
                if req["model"] == JUDGE:
                    data = {"S1": "2000", "S2": "June"}
                elif "Re-read" in req["messages"][0]["content"]:
                    data = {"S1": "2000", "S2": "2001"}
                else:
                    data = {"S1": "Los Angeles", "S2": "2001"}
                self.done[k] = {
                    "answer": json.dumps(data),
                    "prompt_tokens": 3,
                    "output_tokens": 2,
                }
                return self.done[k]

            def assert_fresh(self, k):
                if k in self.done:
                    raise AssertionError("duplicate control request")

        self.assertNotEqual(JUDGE, WRITER)
        r = study([("id", "When?", DOCS, {"S1": ["2000"], "S2": ["2001"]})], Fake())
        self.assertEqual(r["unique_acquired_calls"], 4)
        self.assertEqual(r["routes"]["fill_qwen"]["calls"], 1)
        self.assertEqual(r["routes"]["adjudicated"]["correct"], 2)
        self.assertEqual(r["routes"]["reread"]["tokens"], 15)
