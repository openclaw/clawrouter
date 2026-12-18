import json
import unittest
from pathlib import Path

from contract import expected
from replay import choose, decisions, summarize

HERE = Path(__file__).resolve().parent


class TestDifferentialSelection(unittest.TestCase):
    def test_shared_graph_child_survives_only_while_referenced(self):
        case = {
            "edges": [["", "a"], ["", "b"], ["a", "c"], ["b", "c"], ["c", "d"]],
            "remove": ["a"],
        }
        self.assertEqual(
            expected("fromager", case), {"nodes": ["b", "c", "d"], "consistent": True}
        )
        case["remove"].append("b")
        self.assertEqual(expected("fromager", case), {"nodes": [], "consistent": True})

    def test_wrong_direction_and_failed_preservation_prevent_switch(self):
        oracle = [1, 2]
        for observations, chosen in (
            ({"a": [0, 2], "b": [1, 2]}, "b"),
            ({"a": [0, 2], "b": [1, 0]}, "a"),
            ({"a": [3, 2], "b": [4, 2]}, "a"),
        ):
            self.assertEqual(choose(observations, oracle, [0], [1], "a", "b"), chosen)

    def test_separate_authored_pairs_from_other_draws(self):
        data = json.loads((HERE / "study.json").read_bytes())
        grades = json.loads((HERE / "grades.json").read_bytes())
        report = summarize(decisions(data), grades)
        self.assertEqual(report["authored/mixed"]["pairs"], 2)
        self.assertEqual(report["authored/mixed"]["distinguished"], 1)
        self.assertEqual(report["other_rotations/mixed"]["distinguished"], 3)
        self.assertEqual(
            sum(r["rescues"] + r["regressions"] for r in report.values()), 0
        )

    def test_application_and_registered_acceptance_can_differ(self):
        grades = json.loads((HERE / "grades.json").read_bytes())["canvasapi"]
        native = json.loads((HERE / "qualification.json").read_bytes())["lifecycle"]
        for arm in ("S3", "S4", "reference"):
            if arm != "reference":
                self.assertTrue(grades[arm])
            for scope in ("account", "course", "user"):
                rows = native["runs"][arm][scope]
                self.assertFalse(native["traces"][rows["string"]]["passed"])
                self.assertTrue(native["traces"][rows["feature"]]["passed"])


if __name__ == "__main__":
    unittest.main()
