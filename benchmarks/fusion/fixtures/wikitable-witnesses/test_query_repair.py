from pathlib import Path
import json
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from databench_review import PUBLISHED, choices, project, score, summarize
from query_repair import LLAMA, QWEN, answer_key, calculate, context_from_tables, feedback, matches, request, select


class ExampleQueryTests(unittest.TestCase):
    def setUp(self):
        self.files = TemporaryDirectory()
        self.addCleanup(self.files.cleanup)
        self.paths = {}
        for name, values in (("sample", [4, 5]), ("full", [4, 5, 6])):
            path = Path(self.files.name) / (name + ".db")
            db = sqlite3.connect(path)
            db.execute("CREATE TABLE records (points INTEGER)")
            db.executemany("INSERT INTO records VALUES (?)", ((v,) for v in values))
            db.commit()
            db.close()
            self.paths[name] = path
        self.case = {"question": "How many points in total?", "type": "number", "example": "9",
                     "schema": [{"name": "points", "type": "INTEGER", "examples": [4, 5]}],
                     "rows": 3, "sample_rows": 2}

    def test_one_query_applies_to_example_and_unseen_rows(self):
        for relation in ("records", "scores"):
            r = calculate(self.case, self.paths, "SELECT sum(points) FROM " + relation)
            self.assertTrue(r["passes"])
            self.assertEqual(r["relation"], relation)
            self.assertEqual(r["full"]["value"], 15)
        missing = calculate(self.case, self.paths, "SELECT sum(other) FROM scores")
        self.assertFalse(missing["passes"])
        self.assertIn("no such column", missing["sample"]["error"])

    def test_counts_and_common_table_expressions_on_an_input_alias(self):
        count = calculate({**self.case, "example": "2"}, self.paths, "SELECT count(*) FROM scores")
        self.assertTrue(count["passes"])
        self.assertEqual(count["full"]["value"], 3)
        for table in ("records", "scores"):
            sql = f"WITH subset AS (SELECT points FROM {table}) SELECT sum(points) FROM subset"
            self.assertTrue(calculate(self.case, self.paths, sql)["passes"])

    def test_repair_requires_a_passing_example_and_selects_one_result(self):
        first = calculate(self.case, self.paths, "SELECT count(*) FROM records")
        fixed = calculate(self.case, self.paths, "SELECT sum(points) FROM records")
        bad = calculate(self.case, self.paths, "SELECT min(points) FROM records")
        self.assertFalse(first["passes"])
        self.assertEqual(select(first, fixed)["full"]["value"], 15)
        self.assertIs(select(first, bad), first)
        self.assertIs(select(fixed, bad), fixed)
        self.assertEqual(feedback(first), {"sql": first["sql"], "sample_result": {"status": "ok", "value": 2}})

    def test_input_excludes_hidden_full_gold_and_unrelated_data(self):
        body = request({**self.case, "answer": "hidden-full-answer", "columns_used": "oracle"}, QWEN)
        self.assertNotIn("hidden-full-answer", str(body))
        self.assertNotIn("oracle", str(body))
        self.assertIn('"example":"9"', body["messages"][1]["content"])

    def test_example_match_preserves_types_multiplicity_and_execution_errors(self):
        self.assertTrue(matches({"status":"ok", "value":[4, 4, 2]}, "list[number]", "[2,4,4]"))
        self.assertFalse(matches({"status":"ok", "value":[4, 2]}, "list[number]", "[2,4,4]"))
        self.assertEqual(answer_key("list[category]", "[London, Sydney]"), answer_key("list[category]", ["Sydney", "London"]))
        self.assertTrue(matches({"status":"ok", "value":0}, "boolean", "no"))
        self.assertFalse(matches({"status":"error", "error":"no result"}, "category", "None"))
        self.assertTrue(matches({"status":"ok", "value":None}, "number", "None"))

    def test_user_context_uses_snapshot_sizes_and_example_preview(self):
        c = context_from_tables({k: self.case[k] for k in ("question", "type", "example")}, self.paths)
        self.assertEqual(c, self.case)
        first = calculate(c, self.paths, "SELECT count(*) FROM records")
        q = request(c, QWEN, feedback(first))
        other = request(c, LLAMA, feedback(first))
        self.assertEqual({**q, "model": LLAMA}, other)
        self.assertNotIn("full_result", str(other["messages"]))

    def test_conditional_replay_keeps_bad_repairs_out_and_charges_actual_stages(self):
        def stage(sample, full):
            return {"sample": sample, "full": full, "input": 20, "output": 5, "native_ns": 100}
        row = {"example": "known", "target": "held", "stages": {
            "primary": stage("wrong", "wrong"), "large": stage("known", "held"),
            "self_repair": stage("wrong", "held"), "peer_repair": stage("known", "held")}}
        decisions = choices(row)
        self.assertEqual(decisions["self_repair"][0], "wrong")
        self.assertEqual(decisions["peer_repair"][0], "held")
        report = summarize([row])
        self.assertEqual(report["peer_rescues_harms"]["self_repair"], [1, 0])
        self.assertEqual(report["policies"]["independent"]["calls"], 2)
        row["stages"] = {"primary": stage("known", "wrong"), "large": stage("known", "held")}
        report = summarize([row])
        self.assertEqual(report["passed_but_wrong"], 1)
        self.assertEqual(report["direct_pair"]["untriggered_large_only"], 1)
        self.assertEqual(report["policies"]["peer_repair"]["calls"], 1)

    def test_verify_requires_matching_predictions_before_reading_targets(self):
        with self.assertRaisesRegex(ValueError, "published predictions"):
            project([], {}, Path("absent-source"), [{"id": "unexpected", "target": "secret"}])

    def test_scalar_and_list_shapes(self):
        scalar = calculate(self.case, self.paths, "SELECT points FROM records")
        self.assertFalse(scalar["passes"])
        case = {**self.case, "type":"list[number]", "example":"[5,4]"}
        result = calculate(case, self.paths, "SELECT points FROM records")
        self.assertTrue(result["passes"])
        self.assertEqual(result["full"]["value"], [4,5,6])


    def test_published_predictions_and_conditional_usage(self):
        report = score(json.loads(PUBLISHED.read_bytes()))
        confirmation = report["confirm"]
        counts = {k: (v["correct"], v["calls"]) for k, v in confirmation["policies"].items()}
        self.assertEqual(counts, {"copy": (4, 0), "primary": (18, 30), "large": (18, 30),
                                  "peer_repair": (18, 38), "independent": (19, 38), "self_repair": (19, 38)})
        self.assertEqual(confirmation["direct_pair"]["neither"], 10)
        self.assertEqual(confirmation["peer_rescues_harms"]["primary"], [0, 0])
        self.assertEqual(report["confirm_changed"]["questions"], 26)
        self.assertEqual(report["dev"]["triggered"], 4)
