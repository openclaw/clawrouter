from decimal import Decimal
from pathlib import Path
import unittest

from replay import Result, admissible, choose, exact, read_rows, report, shape


class GridReplay(unittest.TestCase):
    def test_grid_schema(self):
        for invalid in [None, [], [[]], [[1], [2, 3]], [[True]], [[10]], [[0] * 31]]:
            self.assertIsNone(shape(invalid))
        self.assertFalse(exact([[1]], [[True]]))

    def test_square_examples_leave_orientation_ambiguous(self):
        demos = [{"input": [[0]], "output": [[0]]},
                 {"input": [[1, 0], [0, 1]], "output": [[0, 1], [1, 0]]}]
        self.assertTrue(admissible(demos, [[0, 1, 0]], [[0], [1], [0]]))
        self.assertFalse(admissible(demos, [[0, 1, 0]], [[0], [1]]))
        self.assertFalse(admissible(demos, [[0, 1, 0]], [[2, 1, 0]]))

    def test_abstains_when_no_shape_or_palette_rule_applies(self):
        demos = [{"input": [[0]], "output": [[1, 2]]},
                 {"input": [[3, 4]], "output": [[0], [1], [2]]}]
        self.assertTrue(admissible(demos, [[3]], [[8, 9], [7, 6]]))

    def test_decision_independent_of_correctness(self):
        for primary_correct in (True, False):
            for peer_correct in (True, False):
                primary = Result(False, primary_correct, Decimal(0), 10)
                peer = Result(True, peer_correct, Decimal(1), 15)
                self.assertEqual(choose("gate", primary, peer), ([peer], [primary, peer]))
                self.assertEqual(choose("gate", peer, primary), ([peer], [peer]))

    def test_pinned_panel(self):
        replay = report(read_rows(Path(__file__).with_name("observations.csv")))
        self.assertEqual((replay["tasks"], replay["boards"]), (94, 126))
        policies = replay["policies"]
        self.assertEqual(policies["gpt"]["boards_solved"], 112)
        self.assertEqual(policies["gate_claude"]["calls"], 128)
        self.assertEqual(policies["gpt_twice"]["boards_solved"], 119)
        self.assertEqual(replay["paired_task_wins_losses"]["gpt_plus_gemini vs gpt_twice"], [4, 5])


if __name__ == "__main__":
    unittest.main()
