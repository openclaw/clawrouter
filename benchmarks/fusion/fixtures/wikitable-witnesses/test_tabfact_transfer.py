import json
from unittest import TestCase
from unittest.mock import patch

from tabfact_transfer import PUBLISHED, collect, corroborated, fits, score


class TransferTests(TestCase):
    def test_both_labels_must_match_raw_annotations(self):
        annotations = [{"page": [["a ( yes )", "b."], [1, 0], "title"]}]
        self.assertTrue(corroborated(annotations, "page", "a (yes).", "b"))
        self.assertFalse(corroborated(annotations, "page", "a (no).", "b"))
        self.assertFalse(corroborated(annotations, "page", "b", "a (yes)"))
        annotations.append({"page": [["b"], [1], "title"]})
        self.assertFalse(corroborated(annotations, "page", "a (yes)", "b"))

    def test_rotate_every_reader_order_while_hiding_scout_votes(self):
        cases = [{"id": str(i), "source": str(i), "context": {"question": f"claim {i}", "title": "race",
                                                              "table": [["points"], ["4"]]}} for i in range(6)]
        calls = []
        def native(body, cache, live):
            self.assertFalse(live)
            content = json.loads(body["messages"][1]["content"])
            self.assertNotIn("verdict", content)
            self.assertNotIn("gold", content)
            if "audit" in content:
                audit = content["audit"]
                calls.append("bare" if audit is None else "stats" if "columns" in audit else "peer")
            else:
                calls.append("scout")
            return {"rows": [1], "column": 1, "verdict": "false"}, {"request": str(len(calls))}
        with patch("tabfact_transfer.native_call", side_effect=native):
            rows = collect(cases, None, False)
        self.assertEqual(calls[:6], ["scout"] * 6)
        orders = [tuple(calls[i:i + 3]) for i in range(6, len(calls), 3)]
        self.assertEqual(len(set(orders)), 6)
        for row in rows:
            self.assertEqual(set(row["stages"]), {"qwen", "bare", "column_stats", "qwen_review"})

    def test_size_bound_includes_multi_digit_row_ids(self):
        context = {"title": "race", "question": "twelve entries", "table": [["points"], *[["4"] for _ in range(12)]]}
        with patch("tabfact_transfer.final_request") as final:
            self.assertTrue(fits(context))
        evidence = final.call_args.args[1]
        self.assertEqual([i for i, _ in evidence["selected_rows"]], [10, 11, 12])

    def test_published_replication_and_paired_changes(self):
        result = score(json.loads(PUBLISHED.read_bytes()))
        self.assertEqual(result["native_calls"], 192)
        expected = {"bare": (34, 11), "column_stats": (34, 11), "qwen_review": (33, 10), "qwen": (35, 11)}
        self.assertEqual({k: (v["claims"], v["pairs"]) for k, v in result["policies"].items()}, expected)
        self.assertEqual(result["column_stats_vs"]["bare"], {"claims_rescued": 3, "claims_harmed": 3,
                         "pages": {"rescued": 1, "harmed": 1, "two_sided_p": 1}})

    def test_reject_incomplete_transfer(self):
        with self.assertRaisesRegex(ValueError, "24 complete"):
            score([])
