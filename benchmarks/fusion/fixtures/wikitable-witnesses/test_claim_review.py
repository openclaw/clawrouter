import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from claim_review import QWEN, all_column_evidence, cell_evidence, first_request, final_request, parsed, review, verdict
from native_generation import MANIFESTS
from tabfact_bench import STAGES, join_labels, label_cases, native_call, paired, validate_stages
from tabfact_bench import report
from table_witness import context_id
from tabfact_sample import digest

CONTEXT = {"title": "races", "question": "Two drivers tied for first.",
           "table": [["driver", "points"], ["A", "25"], ["B", "25"], ["C", "18"]]}


class ClaimReviewTests(unittest.TestCase):
    def test_recompute_entire_column_and_keep_ties(self):
        evidence = cell_evidence(CONTEXT, {"rows": [2], "column": 2, "verdict": "false", "sum": 1})
        self.assertEqual(evidence["max"], {"value": 25, "row_ids": [1, 2]})
        self.assertEqual(evidence["sum"], 68)
        self.assertEqual(evidence["selected_rows"], [[2, ["B", "25"]]])
        self.assertNotIn("verdict", evidence)
        mixed = {**CONTEXT, "table": [*CONTEXT["table"], ["D", "—"]]}
        self.assertNotIn("sum", cell_evidence(mixed, {"rows": [], "column": 2}))

    def test_column_stats_use_full_source_without_a_scout(self):
        audit = all_column_evidence(CONTEXT)
        self.assertEqual(audit["data_rows"], 3)
        self.assertEqual(audit["columns"][0]["distinct_nonempty_literals"], 3)
        self.assertNotIn("sum", audit["columns"][0])
        self.assertEqual(audit["columns"][1]["max"], {"value": 25, "row_ids": [1, 2]})
        self.assertNotIn("selected_rows", audit["columns"][1])
        def send(body):
            self.assertEqual(body, final_request(CONTEXT, audit, "reader"))
            return {"model": "reader", "done": True, "done_reason": "stop",
                    "message": {"role": "assistant", "content": '{"verdict":"true"}'}}
        self.assertEqual(review(CONTEXT, None, "reader", send, all_columns=True)["final"], "true")

    def test_invalid_coordinates_and_incomplete_generations(self):
        for rows, col in [([0], 1), ([1, 1], 1), ([True], 1), ([1], True), ([4], 1), ([1], 0)]:
            self.assertIsNone(cell_evidence(CONTEXT, {"rows": rows, "column": col}))
        self.assertEqual(parsed({"model": "m", "done": True, "done_reason": "length",
                                 "message": {"role": "assistant", "content": '{"verdict":"true"}'}}, "m"), {})

    def test_final_reader_sees_original_source_without_vote_or_identity(self):
        requests = []
        def send(body):
            requests.append(body)
            text = '{"rows":[1],"column":2,"verdict":"false"}' if len(requests) == 1 else '{"verdict":"true"}'
            return {"model": body["model"], "done": True, "done_reason": "stop",
                    "message": {"role": "assistant", "content": text}}
        result = review(CONTEXT, "first-model", "last-model", send)
        self.assertEqual((result["first"], result["final"]), ("false", "true"))
        audit = cell_evidence(CONTEXT, {"rows": [1], "column": 2})
        self.assertEqual(requests[1], final_request(CONTEXT, audit, "last-model"))
        payload = json.loads(requests[1]["messages"][1]["content"])
        self.assertEqual(payload["claim"], CONTEXT["question"])
        self.assertEqual(payload["rows"], [[1, ["A", "25"]], [2, ["B", "25"]], [3, ["C", "18"]]])
        self.assertNotIn("first-model", str(payload))
        self.assertNotIn("false", str(payload))

    def test_reader_only_calls_final_without_an_audit(self):
        calls = []
        def send(body):
            calls.append(body)
            return {"model": "reader", "done": True, "done_reason": "stop",
                    "message": {"role": "assistant", "content": '{"verdict":"true"}'}}
        self.assertEqual(review(CONTEXT, None, "reader", send), {"audit": None, "first": None, "final": "true"})
        self.assertEqual(calls, [final_request(CONTEXT, None, "reader")])

    def test_verdict_schema_must_match_stage(self):
        self.assertIsNone(verdict({"verdict": "true", "extra": 0}))
        self.assertIsNone(verdict({"verdict": "false"}, scout=True))
        self.assertEqual(verdict({"rows": [], "column": 1, "verdict": "true"}, scout=True), "true")

    def test_incomplete_stages_cannot_be_joined_to_labels(self):
        row = {"id": "id", "table": "table", "context_id": context_id(CONTEXT), "stages": {}}
        with self.assertRaises(ValueError):
            validate_stages([row])
        rec = {"request": "a"*64, "input": 3, "output": 2, "native_ns": 70, "verdict": None}
        row["stages"] = dict.fromkeys(STAGES, rec)
        validate_stages([row])
        row["stages"]["bare"] = {**rec, "native_ns": -1}
        with self.assertRaises(ValueError):
            validate_stages([row])

    def test_frozen_study_replays_all_pages_and_corroborated_subset(self):
        rows = json.loads(Path(__file__).with_name("tabfact-observations.json").read_text())
        result = report(rows)
        self.assertEqual(result["all"]["native_calls"], 272)
        self.assertEqual(result["all"]["primary"], {"rescued": 0, "harmed": 0, "two_sided_p": 1})
        expected = {"qwen": (37, 14), "llama": (36, 12), "bare": (37, 14), "column_stats": (39, 15),
                    "llama_review": (36, 13), "qwen_review": (36, 13)}
        self.assertEqual({k: (v["claims"], v["pairs"]) for k, v in result["all"]["policies"].items()}, expected)
        self.assertEqual(result["corroborated_claims_on_complete_pages"], 30)
        self.assertEqual(result["corroborated"]["policies"]["column_stats"]["pairs"], 8)

    def test_source_labels_must_agree_with_contrast_file(self):
        page = "table"
        cases = [{"source": page, "id": digest(page, text), "context": {"question": text}} for text in ("a", "b")]
        files = {"collected_data/r1_training_all.json": {page: [["a", "b"], [1, 0], "caption"]},
                 "collected_data/r2_training_all.json": {}, "pairwise_data/all_positive_negative_pairs.json": [[page, "a", "b"]]}
        with patch("tabfact_bench.source", side_effect=lambda _, path: json.dumps(files[path])):
            self.assertEqual(label_cases(cases, None), {cases[0]["id"]: {"gold": "true", "source_check": "exact"},
                                                           cases[1]["id"]: {"gold": "false", "source_check": "exact"}})
            files["collected_data/r2_training_all.json"] = {page: [["b"], [1], "caption"]}
            with self.assertRaisesRegex(ValueError, "conflicting"):
                label_cases(cases, None)
            files["collected_data/r2_training_all.json"] = {}
            files["pairwise_data/all_positive_negative_pairs.json"] = [[page, "b", "a"]]
            with self.assertRaisesRegex(ValueError, "contrast pair"):
                label_cases(cases, None)

    def test_mismatched_staged_receipts_fail_before_source_labels(self):
        rec = {"request": "a" * 64, "input": 3, "output": 2, "native_ns": 70, "verdict": None}
        fake = [{"id": "case", "stages": dict.fromkeys(STAGES, rec)}]
        with patch("tabfact_bench.predict", return_value=[]) as replay, patch("tabfact_bench.label_cases") as gold:
            with self.assertRaisesRegex(ValueError, "native stages"):
                join_labels([], fake, "sources", "calls")
            replay.assert_called_once_with([], "calls", allow_inference=False)
            gold.assert_not_called()

    def test_replay_requires_receipt_bound_to_pinned_model(self):
        native = {"model": QWEN, "done": True, "done_reason": "stop", "prompt_eval_count": 12,
                  "eval_count": 5, "total_duration": 30,
                  "message": {"role": "assistant", "content": '{"rows":[1],"column":2,"verdict":"true"}'}}
        body = first_request(CONTEXT, QWEN)
        with tempfile.TemporaryDirectory() as home:
            cache = Path(home)
            with patch("native_generation.verify_installed") as verify, patch("native_generation.invoke", return_value=native) as send:
                first = native_call(body, cache, True)
                self.assertEqual(verify.call_count, 2)
                self.assertEqual(native_call(body, cache, False), first)
                send.assert_called_once_with(body)
            dest = cache / (first[1]["request"] + ".json")
            record = json.loads(dest.read_text())
            self.assertEqual(record["manifest"], MANIFESTS[QWEN])
            record["manifest"] = "old"
            dest.write_text(json.dumps(record))
            with self.assertRaises(ValueError):
                native_call(body, cache, False)

    def test_oversize_table_fails_before_inference(self):
        context = {**CONTEXT, "table": [["song"], ["♪" * 3000]]}
        with self.assertRaisesRegex(ValueError, "prompt limit"):
            first_request(context, "m")

    def test_claim_changes_invalidate_native_request_cache(self):
        other = {**CONTEXT, "question": "Only one driver was first."}
        self.assertNotEqual(first_request(CONTEXT, "m"), first_request(other, "m"))

    def test_pair_is_one_unit_and_missing_vote_fails(self):
        def row(page, gold, base, peer):
            return {"table": page, "gold": gold, "stages": {"a": {"verdict": base}, "b": {"verdict": peer}}}
        data = [row("x", "true", "false", "true"), row("x", "false", "false", "false"),
                row("y", "true", "true", None), row("y", "false", "false", "false")]
        self.assertEqual(paired(data, "a", "b"), {"rescued": 1, "harmed": 1, "two_sided_p": 1})
        with self.assertRaises(ValueError):
            paired(data[:3], "a", "b")
