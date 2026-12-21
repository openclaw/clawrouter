import unittest

from grid_programs import crop, grid, hypotheses, predict_colors
from program_routes import dispatch


class ProgramTests(unittest.TestCase):
    def test_unseen_colors_do_not_extend_a_learned_map(self):
        demo = [grid([[1, 2]]), grid([[2, 1]])]
        target = [grid([[7, 8]]), grid([[8, 7]])]
        self.assertEqual(list(predict_colors(demo, target, [grid([[3]])])), [])
        self.assertEqual(
            list(predict_colors(demo, target, [grid([[2]])])), [(grid([[8]]),)]
        )

    def test_a_single_demonstration_cannot_teach_a_recoloring(self):
        demo = [grid([[1, 2]]), grid([[1, 1]])]
        target = [grid([[8, 3]]), grid([[8, 8]])]
        self.assertEqual(list(predict_colors(demo, target, [grid([[2]])])), [])

    def test_fixed_symmetries_tiles_and_multi_board_bundles(self):
        examples = [
            {"input": [[1, 2], [3, 0]], "output": [[3, 1, 3, 1], [0, 2, 0, 2]]},
            {"input": [[4, 5], [6, 7]], "output": [[6, 4, 6, 4], [7, 5, 7, 5]]},
        ]
        self.assertEqual(
            hypotheses(examples, [[[7, 1], [4, 2]], [[8, 0], [4, 9]]]),
            {(grid([[4, 7, 4, 7], [2, 1, 2, 1]]), grid([[4, 8, 4, 8], [9, 0, 9, 0]]))},
        )

    def test_crop_and_ambiguous_demonstrations(self):
        self.assertIsNone(crop(grid([[1, 2]]), "modal"))
        self.assertIsNone(crop(grid([[0, 0]]), "zero"))
        self.assertEqual(crop(grid([[0, 0, 0], [0, 1, 0]]), "zero"), grid([[1]]))
        same = {"input": [[1, 1], [1, 1]], "output": [[1, 1], [1, 1]]}
        self.assertGreater(len(hypotheses([same, same], [[[1, 2], [3, 4]]])), 1)

    def test_dispatch_skips_unneeded_workers_and_charges_failed_confirmation(self):
        a, b, c = ((grid([[n]]),) for n in (1, 2, 3))
        panel = {"high": (a,), "peer": (c,)}
        self.assertEqual(dispatch("unique", {b}, panel), (b, ()))
        self.assertEqual(dispatch("peer_on_ambiguity", {b, c}, panel), (c, ("peer",)))
        self.assertEqual(
            dispatch("peer_on_ambiguity", {a, b}, panel), (a, ("peer", "high"))
        )
        self.assertEqual(dispatch("peer_confirms", {b}, panel), (a, ("peer", "high")))
        self.assertEqual(dispatch("peer_confirms", set(), panel), (a, ("high",)))
