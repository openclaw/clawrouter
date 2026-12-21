import unittest

from prepare import examples, split
from score import STAGES, grade_stage, scores, select, verify_packet


class StringExamples(unittest.TestCase):
    def test_ground_rows_and_hidden_query_order(self):
        text = '(synth-fun f ((x String)) String\n(constraint (= (f "ab") "a""b"))\n(constraint (= (f "cd") "c\nd"))'
        self.assertEqual(examples(text), {("ab",): 'a"b', ("cd",): "c\nd"})
        rows = {(str(i),): str(i + 5) for i in range(8)}
        packet, truth = split("test", rows)
        verify_packet(packet, truth)
        correct = [rows[k] for k in packet["limited"]["queries"]]
        self.assertEqual(
            grade_stage("primary", {"values": correct}, truth),
            {"outcome": "correct", "witness": True},
        )
        wrong = correct.copy()
        wrong[truth["witness_indexes"][0]] = "different"
        self.assertEqual(
            grade_stage("primary", {"values": wrong}, truth),
            {"outcome": "correct", "witness": False},
        )

    def test_three_row_transfer_keeps_named_and_unnamed_predictions_separate(self):
        rows = {("xa",): "a", ("xb",): "b", ("xc",): "c"}
        packet, truth = split("remove-prefix", rows, allow_three=True)
        verify_packet(packet, truth)
        self.assertEqual(len(packet["limited"]["examples"]), 1)
        self.assertEqual(len(packet["limited"]["queries"]), 2)
        mixed = [rows[k] for k in packet["limited"]["queries"]]
        wrong = mixed.copy()
        wrong[truth["final_indexes"][0]] = "incorrect"
        receipts = {}
        for stage in (*STAGES, "untitled_qwen", "untitled_llama"):
            values = truth["final"] if stage.endswith("_full") else mixed
            receipts[stage] = {
                "values": wrong if stage.startswith("untitled_") else values,
                "input": 7,
                "output": 2,
            }
        routes = scores(truth, receipts)["routes"]
        self.assertEqual(routes["qwen"]["outcome"], "correct")
        self.assertEqual(routes["untitled_qwen"]["outcome"], "wrong")
        self.assertEqual(
            routes["untitled_qwen_then_llama"],
            {"outcome": "wrong", "calls": 1, "tokens": 9},
        )

    def test_failing_witness_escalates_and_abstains(self):
        arms = {
            "primary": {"outcome": "correct", "witness": False},
            "peer": {"outcome": "wrong", "witness": False},
            "retry": {"outcome": "correct", "witness": True},
            "qwen_full": {"outcome": "wrong", "witness": None},
        }
        self.assertEqual(
            select(arms, "qwen_then_llama"), ("unresolved", ["primary", "peer"])
        )
        self.assertEqual(
            select(arms, "qwen_then_retry"), ("correct", ["primary", "retry"])
        )
        self.assertEqual(
            select(arms, "qwen_then_all_labels"), ("wrong", ["primary", "qwen_full"])
        )
        arms["primary"]["witness"] = True
        self.assertEqual(select(arms, "qwen_then_llama"), ("correct", ["primary"]))
