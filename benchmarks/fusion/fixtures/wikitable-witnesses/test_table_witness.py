import json
import subprocess
import sys
import unittest
from pathlib import Path

from table_witness import context_id, evaluate, plan_peer, select
from replay import dispatch_cost, replay

TABLE = [["Club", "Points"], ["Blue", "1,001"], ["Green", "995"], ["Blue", "6"]]

CONTEXT = {"title": "League", "question": "How many?", "table": TABLE}


def receipt(op, rows, column):
    return {"attempt_id": "a", "context_id": context_id(CONTEXT), "complete": True, "witness": {"op": op, "rows": rows, "column": column}}


def pair(first, second, match):
    peer = {**second, "attempt_id": "b"} if isinstance(second, dict) else second
    return select(CONTEXT, first, peer, match)


class TableWitnessTest(unittest.TestCase):
    def test_frozen_transfer(self):
        source = Path(__file__).with_name("observations.jsonl")
        result = replay([json.loads(line) for line in source.read_text().splitlines()])
        self.assertEqual((result["questions"], result["scored"]), (48, 48))
        self.assertEqual(result["policies"]["large+peer/expression"], {"correct": 17, "wrong": 0, "abstained": 31})
        self.assertEqual(result["overlap"]["large+peer/tagged"]["same_wrong_evidence"], 10)
        self.assertEqual(result["dispatch"]["large-then-peer/expressions"]["after_first_validation"]["calls"], 75)

    def test_equal_count_can_hide_different_rows(self):
        first = receipt("count_rows", [1, 2], 0)
        other = receipt("count_rows", [1, 3], 0)
        self.assertEqual(pair(first, other, "value")["answer"], 2)
        self.assertEqual(pair(first, other, "evidence")["reason"], "different_evidence")
        reordered = receipt("count_rows", [2, 1], 0)
        self.assertEqual(pair(first, reordered, "evidence")["answer"], 2)

    def test_equal_numbers_from_different_operations(self):
        first = receipt("difference", [1, 2], 2)
        other = receipt("read_cell", [3], 2)
        self.assertEqual(pair(first, other, "value")["answer"], 6)
        self.assertEqual(pair(first, other, "evidence")["reason"], "different_evidence")
        reverse = receipt("difference", [2, 1], 2)
        self.assertEqual(pair(first, reverse, "value")["reason"], "different_values")

    def test_count_needs_no_synthetic_column(self):
        old = receipt("count_rows", [1, 3], 0)
        new = {**old, "witness": {"op": "count_rows", "rows": [3, 1]}}
        self.assertEqual(pair(old, new, "evidence")["answer"], 2)
        self.assertIsNone(pair(old, receipt("count_rows", [1, 3], 1), "value")["answer"])
        self.assertIsNone(evaluate(TABLE, {"op": "read_cell", "rows": [1]}))

    def test_sum_and_distinct_normalize_only_commutative_order(self):
        for op, column, expected in [("sum_cells", 2, 2002), ("distinct_count", 1, 2)]:
            first = receipt(op, [2, 3, 1], column)
            second = receipt(op, [1, 2, 3], column)
            self.assertEqual(pair(first, second, "evidence")["answer"], expected)

    def test_empty_count_is_distinct_from_missing_or_invalid(self):
        zero = receipt("count_rows", [], 0)
        self.assertEqual(pair(zero, zero, "evidence")["answer"], 0)
        for bad in [None, {**zero, "complete": False}, {**zero, "complete": 1},
                    receipt("unsupported", [], 0), receipt("count_rows", [1, 1], 0),
                    receipt("count_rows", [True], 0), receipt("count_rows", [0], 0),
                    receipt("read_cell", [4], 2), receipt("read_cell", [2], 0),
                    receipt("sum_cells", [1], 1), receipt("sum_cells", [], 2)]:
            self.assertIsNone(pair(bad, bad, "value")["answer"])

    def test_invalid_number_grouping_and_blank_distinct(self):
        for value in ["1,0", "12 km", "", "3.5"]:
            self.assertIsNone(evaluate([["A"], [value]], receipt("read_cell", [1], 1)["witness"]))
        column = [["A"], [" "], ["blue"], [" blue "], ["green"]]
        self.assertEqual(evaluate(column, receipt("distinct_count", [1], 1)["witness"]).value, 0)
        self.assertEqual(evaluate(column, receipt("distinct_count", [1, 2, 3, 4], 1)["witness"]).value, 2)

    def test_cannot_count_one_attempt_twice(self):
        same = receipt("count_rows", [1], 0)
        self.assertEqual(select(CONTEXT, same, same, "evidence")["reason"], "distinct_attempts_required")
        self.assertEqual(select(CONTEXT, {**same, "attempt_id": " "}, same, "evidence")["reason"], "missing_attempt_id")

    def test_context_binding_includes_question_title_and_row_order(self):
        same = receipt("count_rows", [1], 0)
        for changed in [{**CONTEXT, "question": "How many blue?"}, {**CONTEXT, "title": "Another season"},
                        {**CONTEXT, "table": [TABLE[0], *reversed(TABLE[1:])]}]:
            self.assertEqual(select(changed, same, same, "value")["reason"], "different_context")

    def test_schedule_only_after_a_usable_first_receipt(self):
        zero = receipt("count_rows", [], 0)
        self.assertEqual(plan_peer(CONTEXT, zero), {"status": "request_peer", "context_id": context_id(CONTEXT)})
        for bad in [{**zero, "complete": False}, receipt("read_cell", [0], 1), None]:
            self.assertEqual(plan_peer(CONTEXT, bad), select(CONTEXT, bad, zero, "value"))

    def test_cli_reads_original_cells(self):
        path = Path(__file__).with_name("table_witness.py")
        same = receipt("difference", [1, 2], 2)
        request = {"context": CONTEXT, "first": same, "second": {**same, "attempt_id": "b"}}
        result = subprocess.run([sys.executable, str(path), "apply", "--match", "evidence"], input=json.dumps(request),
                                capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout), {"status": "accepted", "answer": 6})
        planned = subprocess.run([sys.executable, str(path), "plan"], input=json.dumps({"context": CONTEXT, "first": same}),
                                 capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(planned.stdout), {"status": "request_peer", "context_id": context_id(CONTEXT)})
        with self.assertRaises(ValueError):
            select({**CONTEXT, "table": [["A"], ["1", "2"]]}, same, same, "evidence")

    def test_dispatch_accounts_for_all_first_calls_and_only_usable_peers(self):
        cases = [{"readings": {"large": first, "peer": second},
                  "tokens": {"large-witness": [10, 4], "peer-witness": [8, 5]}}
                 for first, second in [(None, {}), ({}, {}), (None, None)]]
        costs = dispatch_cost(cases, "readings", "large", "peer")
        self.assertEqual(costs["always_call_both"], {"calls": 6, "input_tokens": 54, "output_tokens": 27})
        self.assertEqual(costs["after_first_validation"], {"calls": 4, "input_tokens": 38, "output_tokens": 17})
        self.assertEqual(dispatch_cost(cases, "readings", "peer", "large")["after_first_validation"]["calls"], 5)


if __name__ == "__main__":
    unittest.main()
