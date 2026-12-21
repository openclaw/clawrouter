import unittest
from unittest.mock import patch

from cases import execute_cases
from tick_report import transfer_inputs


class GridTest(unittest.TestCase):
    def test_new_ranges_cover_both_directions_and_nonpositive_increment_encoding(self):
        xs = list(map(tuple, transfer_inputs()))
        self.assertEqual(len(xs), 84)
        self.assertEqual(len(set(xs)), len(xs))
        self.assertTrue(all((hi, lo, n) in xs for lo, hi, n in xs))
        self.assertEqual({n for _, _, n in xs}, {0.25, 0.5, 0.75, 1, 1.25, 2, 7})

    def test_one_over_budget_case_preserves_other_observations(self):
        def run(module, batch, kind):
            return None if [2] in batch else [{"value": item[0]} for item in batch]

        with patch("cases.execute", side_effect=run):
            self.assertEqual(
                execute_cases("source", [[1], [2], [3]]),
                [{"value": 1}, None, {"value": 3}],
            )
