import csv
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from replay import HERE, load_records, replay, value_digest


class PipelineReplayTest(unittest.TestCase):
    def test_issue_target_and_preservation_counts(self):
        report = replay()
        self.assertEqual(report["tariff_micros"], 237457)
        for actor, grid, targets, polars in (
            ("parent", 14, 0, False),
            ("direct", 14, 0, False),
            ("neutral", 14, 0, False),
            ("grounded", 24, 2, True),
            ("reference", 24, 6, True),
        ):
            with self.subTest(actor=actor):
                row = report["programs"][actor]
                self.assertEqual(
                    (row["grid_passes"], row["released"]["FAIL_TO_PASS"]),
                    (grid, targets),
                )
                self.assertEqual(row["released"]["PASS_TO_PASS"], 125)
                self.assertIs(row["unregistered_polars_pipeline"], polars)

    def test_new_failure_and_actual_transformation(self):
        _, _, values, programs = load_records()
        issue = "date.pipeline.apply"
        parent = values[programs["parent"][issue][1]]
        direct = values[programs["direct"][issue][1]]
        self.assertIn("single column", parent["detail"])
        self.assertIn("ndarray", direct["detail"])
        expected, actual = programs["grounded"][issue]
        self.assertEqual(actual, expected)
        bare = values[programs["grounded"]["date.bare.apply"][0]]
        for stage in ("fit", "transform"):
            self.assertEqual(values[expected][stage]["index"], bare[stage]["index"])
            self.assertNotEqual(
                values[expected][stage]["values"], bare[stage]["values"]
            )

    def test_preservation_proposals_are_checked_on_parent(self):
        run, _, _, records = load_records()
        parent = records["parent"]
        self.assertEqual(*parent["shared-control"])
        self.assertNotEqual(*parent["cross-control"])
        self.assertEqual(parent["cross-control"], parent["date.pipeline.vectorizer"])
        self.assertEqual(run["chosen_feedback"], "date.pipeline.apply")

    def test_exact_matrix_content_is_bound(self):
        _, _, values, programs = load_records()
        key = programs["grounded"]["date.pipeline.vectorizer"][0]
        matrix = values[key]
        matrix["transform"]["index"].reverse()
        self.assertNotEqual(value_digest(matrix), key)

    def test_registered_label_denominators(self):
        with (HERE / "released.csv").open(newline="") as stream:
            rows = list(csv.DictReader(stream))
        for group, n in (
            ("FAIL_TO_PASS", 6),
            ("PASS_TO_PASS", 125),
            ("unregistered", 1),
        ):
            self.assertEqual(sum(row["group"] == group for row in rows), n)

    def test_observation_changes_are_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            run = json.loads((HERE / "run.json").read_bytes())
            for name in ["run.json", *run["fixture_sha256"]]:
                shutil.copyfile(HERE / name, root / name)
            with (root / "observations.csv").open("a") as stream:
                stream.write("\n")
            with self.assertRaisesRegex(ValueError, "observations.csv"):
                replay(root)


if __name__ == "__main__":
    unittest.main()
