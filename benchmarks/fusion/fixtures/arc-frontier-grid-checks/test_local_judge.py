import csv
import unittest

from local_judge import HERE, score, selected_worker


class LocalJudgeTest(unittest.TestCase):
    def test_swapped_order_must_name_the_same_worker(self):
        self.assertEqual(selected_worker(1, "1", "2"), "primary")
        self.assertEqual(selected_worker(2, "1", "2"), "peer")
        self.assertIsNone(selected_worker(1, "2", "2"))
        self.assertIsNone(selected_worker(2, "abstain", "1"))

    def test_complete_receipt_and_controls(self):
        with (HERE / "local-judge.csv").open(newline="") as f:
            rows = list(csv.DictReader(f))
        panels = score(rows)
        self.assertEqual(panels["evidence"]["length_votes"], 48)
        self.assertEqual(panels["compact"]["explicit_abstentions"], 30)
        self.assertEqual(panels["choice-control"]["correct_control_votes"], 5)
        self.assertEqual(panels["choice"]["rescues"], 2)
        self.assertEqual(panels["choice"]["harms"], 1)
        self.assertEqual(panels["choice"]["peer_first_policy"], 8)
        with self.assertRaisesRegex(ValueError, "duplicate"):
            score(rows + rows[:1])
        with self.assertRaisesRegex(ValueError, "incomplete"):
            score(rows[1:])
