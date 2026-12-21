import unittest

from color_conservation import align, conservation, select, signs


class CountsTest(unittest.TestCase):
    def test_varying_positive_counts_and_absence(self):
        training = [
            {"input": [[1, 0, 2]], "output": [[1, 2, 2]]},
            {"input": [[1, 1, 2]], "output": [[1, 2, 1]]},
            {"input": [[2, 3, 3]], "output": [[2, 3, 3]]},
        ]
        self.assertEqual(conservation(training, [[1, 1, 1, 2, 3]]), {1: 3})
        self.assertEqual(conservation(training, [[2, 3]]), {})
        self.assertFalse(signs(training, [[1, 2, 1]], {1: 2}, [[1, 2, 2]])["conserves"])

    def test_same_trigger_for_both_peers_and_shape_guard(self):
        fail = {"structure": True, "conserves": False}
        good = {"structure": True, "conserves": True}
        wrong_shape = {"structure": False, "conserves": True}
        self.assertEqual(select("counts", True, fail, wrong_shape), (True, False))
        self.assertEqual(select("counts", True, fail, good), (True, True))
        self.assertEqual(select("counts", False, fail, good), (False, False))
        self.assertEqual(select("both", False, wrong_shape, good), (True, True))

    def test_actual_indices_and_missing_slots(self):
        def entry(i):
            return {"metadata": {"pair_index": i, "task_id": "t", "model": "m"}}

        pairs = [
            {"attempt_1": None, "attempt_2": entry(1)},
            {"attempt_1": None, "attempt_2": None},
        ]
        self.assertEqual(align(pairs, "t", 2, "m"), {1: pairs[0]})
        with self.assertRaises(ValueError):
            align(pairs, "t", 2, "other")
