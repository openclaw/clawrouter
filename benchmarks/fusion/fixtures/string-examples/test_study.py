import unittest

from prepare import examples, split
from score import grade_stage, select, verify_packet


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
