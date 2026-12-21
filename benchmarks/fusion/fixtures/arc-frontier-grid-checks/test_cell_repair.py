import unittest

from cell_repair import constraints, evaluate, prompt_boards, repair, violations


class CellRepairTests(unittest.TestCase):
    def test_rules_require_independent_examples_and_every_occurrence(self):
        examples = [
            {"input": [[1, 1, 2, 3]], "output": [[4, 4, 2, 3]]},
            {"input": [[1, 2, 2]], "output": [[4, 1, 2]]},
        ]
        self.assertEqual(constraints(examples), {1: 4})
        self.assertEqual(
            constraints([*examples, {"input": [[1]], "output": [[4, 4]]}]), {}
        )

    def test_peer_supports_only_the_proposed_cells(self):
        primary = [[3, 2, 8]]
        candidate = [[5, 7, 9]]
        diff = violations({1: 5}, [[1, 1, 4]], primary)
        self.assertEqual(
            repair(primary, diff, candidate, require_witness=True), [[5, 2, 8]]
        )
        self.assertEqual(repair(primary, diff, [[5]], require_witness=True), primary)
        self.assertEqual(repair(primary, diff, require_witness=False), [[5, 5, 8]])
        self.assertEqual(primary, [[3, 2, 8]])

    def test_one_request_can_cover_two_boards_without_double_charging(self):
        ex = {"input": [[1]], "output": [[3]]}
        task = {"train": [ex, ex], "test": [ex, ex]}
        panels = {
            "p": {"first": ([[[1]], [[1]]], 5, 2), "second": ([[[3]], [[3]]], 4, 1)}
        }
        out = evaluate({"p": task}, panels, "first", "second")
        self.assertEqual(out["trigger_tasks"], 1)
        self.assertEqual(out["trigger_boards"], 2)
        self.assertEqual(out["repairable"]["reachable_by_some_confirmed_edits"], 2)
        route = out["routes"]["confirmed_cells"]
        self.assertEqual(route["exact_boards"], 2)
        self.assertEqual(route["calls"], 2)
        self.assertEqual(route["tokens"], 9)

    def test_prompt_extraction_keeps_test_inputs_and_omits_the_format_example(self):
        self.assertEqual(
            prompt_boards("Input:\n0 1\n4 3\n\n0\n\n[[1,2]]\n"),
            [[[0, 1], [4, 3]], [[0]]],
        )
