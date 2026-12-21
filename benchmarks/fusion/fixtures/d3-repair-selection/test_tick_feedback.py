import unittest

from tick_report import transfer_inputs


class GridTest(unittest.TestCase):
    def test_new_ranges_cover_both_directions_and_nonpositive_increment_encoding(self):
        xs = list(map(tuple, transfer_inputs()))
        self.assertEqual(len(xs), 84)
        self.assertEqual(len(set(xs)), len(xs))
        self.assertTrue(all((hi, lo, n) in xs for lo, hi, n in xs))
        self.assertEqual({n for _, _, n in xs}, {0.25, 0.5, 0.75, 1, 1.25, 2, 7})
