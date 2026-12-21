import json
import unittest
from dataclasses import replace
from types import SimpleNamespace

from contextual_entity import evaluate, parse, rank, request, routes, select_margin
from shadowlink import URI, make_case


def example():
    raw = {
        "example": "Painting in Union Hall.",
        "span": [12, 5],
        "entity_space_name": "Union",
        "entity_name": "Union Building",
    }
    scored = {
        "scores": {
            URI + "Union_Building": [1, 0, 1, 0],
            URI + "Union_Band": [0, 1, 1, 0],
        },
        "ncand": 2,
        "gold": URI + "Union_Building",
        "score_order": ["vsm", "tvsm", "sim", "vrank"],
    }
    return raw, scored


class ContextualEntityTest(unittest.TestCase):
    def test_prompt_hides_gold_role_and_scores_and_relabels_orders(self):
        raw, scored = example()
        case = make_case("Top", raw, scored)
        forward, keys = request(case, "qwen", False)
        other = replace(case, kind="Shadow", gold=case.options[0], scores={})
        self.assertEqual(request(other, "qwen", False)[0], forward)
        data = json.loads(forward["messages"][1]["content"])
        self.assertEqual(set(data), {"before", "marked_mention", "after", "candidates"})
        self.assertEqual(data["marked_mention"], "Union")
        self.assertNotIn(URI, str(data))
        back, reversed_keys = request(case, "qwen", True)
        self.assertNotEqual(forward, back)
        self.assertEqual(keys["C1"], reversed_keys["C2"])
        self.assertIsNone(make_case("Top", {**raw, "span": [0, 5]}, scored))
        self.assertIsNone(make_case("Top", {**raw, "entity_name": "Wrong"}, scored))

    def test_invalid_and_truncated_reads_are_misses(self):
        for answer, stop in [
            ('{"choice":"C2"}', "stop"),
            ('{"choice":"C1","choice":"C1"}', "stop"),
            ('{"choice":"C1"}', "length"),
            ("[]", "stop"),
        ]:
            self.assertIsNone(
                parse({"answer": answer, "stop": stop}, {"C1": "candidate"})
            )

    def test_escalation_uses_only_the_recorded_path(self):
        original = ("qwen", False)
        peer = ("llama", False)
        reads = {original: "a", peer: "b"}
        r = routes(["a", "b", "c"], 0.5, "lead", reads, "qwen")
        self.assertEqual(r["cross"], ("a", [original]))
        reads.update({original: "c", ("qwen", True): "c", ("llama", True): "b"})
        r = routes(["a", "b", "c"], 0.5, "archive", reads, "qwen")
        self.assertEqual(r["cross"], ("b", [original, ("llama", True)]))
        self.assertEqual(r["cross_agreement"][0], "a")
        self.assertEqual(r["same"][0], "c")
        self.assertEqual(r["margin"], ("a", []))
        reads.update({original: None, ("llama", True): None})
        self.assertEqual(routes(["a", "b"], 1, "lead", reads, "qwen")["cross"][0], "a")

    def test_margin_and_rank_ties_do_not_consult_gold(self):
        self.assertEqual(select_margin([(1, "a", "a", "a")]), "archive")
        self.assertEqual(select_margin([(0, "a", "b", "a"), (1, "b", "a", "a")]), 0)
        c = make_case("Top", *example())
        self.assertEqual(
            rank(c, "semantic"),
            rank(replace(c, options=c.options[::-1], gold="other"), "semantic"),
        )

    def test_foreign_receipts_fail_before_calling_model(self):
        c = make_case("Top", *example())
        with self.assertRaisesRegex(ValueError, "unexpected"):
            evaluate(([[c]], {}), SimpleNamespace(done={"foreign": {}}))
