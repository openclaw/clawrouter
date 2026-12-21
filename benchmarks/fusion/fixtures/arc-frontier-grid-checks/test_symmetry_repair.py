import unittest

from symmetry_repair import cell_ceiling, compose, conflicts, decisions, infer, score


class SymmetryRepairTest(unittest.TestCase):
    def test_infer_requires_distinct_nonconstant_demonstrations(self):
        a = [[1, 2, 1], [3, 4, 3]]
        b = [[5, 6, 5], [7, 8, 7]]
        self.assertEqual(infer([{"output": a}, {"output": a}]), [])
        self.assertEqual(infer([{"output": a}, {"output": [[0]]}]), [])
        self.assertEqual(infer([{"output": a}, {"output": b}]), ["columns"])
        self.assertEqual(
            infer([{"output": a}, {"output": b}, {"output": [[1, 2]]}]), []
        )

    def test_peer_can_repair_only_the_conflicting_orbit(self):
        original = [[1, 2, 3], [5, 5, 5]]
        peer = [[1, 2, 1], [4, 3, 4]]
        gold = [[1, 2, 1], [5, 5, 5]]
        options = {"gpt1": original, "gpt2": original, "claude1": peer, "claude2": peer}
        plans = decisions(["columns"], options, "gpt1")
        self.assertEqual(plans["peer/compose"], (gold, True, "claude1"))
        self.assertEqual(plans["peer/whole"], (peer, True, "claude1"))
        self.assertEqual(original[0], [1, 2, 3])
        self.assertEqual(plans["majority"][0], original)
        totals = score(
            [
                {
                    "task": "one",
                    "index": 0,
                    "rules": ["columns"],
                    "options": options,
                    "gold": gold,
                }
            ]
        )["policies"]
        self.assertEqual(totals["gpt1/peer/compose"]["novel_exact"], 1)
        self.assertEqual(totals["gpt1/same/compose"]["boards_exact"], 0)
        bounds = cell_ceiling(
            [
                {
                    "options": options,
                    "gold": gold,
                    "task": "x",
                    "index": 0,
                    "rules": ["columns"],
                }
            ]
        )
        self.assertEqual(bounds["gpt1/claude1"]["additional_cell_cover"], 1)
        self.assertEqual(bounds["gpt1/gpt2"]["missing_color_at_coordinate"], 1)

    def test_group_closure_and_majority(self):
        grid = [[2, 2], [7, 2]]
        broken = conflicts(grid, ["rows", "columns"])
        self.assertEqual(len(broken), 1)
        self.assertEqual(len(broken[0]), 4)
        self.assertEqual(compose(grid, broken, majority=True), [[2, 2], [2, 2]])
        self.assertEqual(compose(grid, broken, [[3], [3]]), grid)
        self.assertEqual(compose(grid, broken, [[2, 2], [2, 3]]), grid)
        self.assertEqual(conflicts([[1, 2, 3]], ["diagonal"]), [])

    def test_untriggered_policies_do_not_read_the_alternate(self):
        self.assertFalse(
            decisions(["columns"], {"gpt1": [[1, 2, 1]]}, "gpt1")["peer/compose"][1]
        )
        self.assertFalse(
            decisions(["columns"], {"gpt1": None}, "gpt1")["peer/whole"][1]
        )


if __name__ == "__main__":
    unittest.main()
