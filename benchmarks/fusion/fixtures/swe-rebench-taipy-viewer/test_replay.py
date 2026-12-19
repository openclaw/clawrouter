import csv
import json
import unittest

from outcome import grade
from replay import HERE, read_recordings, replay, score_released


class ViewerReplayTest(unittest.TestCase):
    def test_frozen_grades_count_issues_and_behaviors_separately(self):
        result = replay()
        self.assertEqual(result["tariff_micros"], 159846)
        for program, expected in {
            "parent": (9, 7, 6, 0),
            "direct": (11, 11, 11, 0),
            "reference": (11, 8, 8, 1),
        }.items():
            with self.subTest(program=program):
                row = result["programs"][program]
                self.assertEqual(
                    (
                        row["display"],
                        row["edit_behavior"],
                        row["both"],
                        row["released"]["FAIL_TO_PASS"],
                    ),
                    expected,
                )
                self.assertEqual(row["released"]["PASS_TO_PASS"], 84)
                self.assertTrue(all(row["astra-preservation"].values()))

    def test_lock_outcomes_distinguish_dispatched_clicks(self):
        results = replay()["programs"]
        for name, expected in (
            ("parent", (4, 8)),
            ("direct", (9, 9)),
            ("reference", (6, 9)),
        ):
            row = results[name]
            self.assertEqual((row["correct_after_click"], row["clicks"]), expected)

    def test_interchange_only_changes_one_side(self):
        manifest, _, _ = read_recordings()
        keys = manifest["module_sha256"]
        ui, adapter = (
            "frontend/taipy/src/DataNodeViewer.tsx",
            "taipy/gui_core/_adapters.py",
        )
        results = replay()["programs"]
        for pair, viewer, server, count in (
            ("direct-ui-new-adapter", "direct", "reference", 11),
            ("reference-ui-old-adapter", "reference", "parent", 5),
        ):
            self.assertEqual(keys[pair][ui], keys[viewer][ui])
            self.assertEqual(keys[pair][adapter], keys[server][adapter])
            self.assertEqual(results[pair]["both"], count)
            self.assertNotIn("released", results[pair])

    def test_json_type_and_click_are_independent(self):
        _, cases, rows = read_recordings()
        candidate = dict(
            rows["direct"]["zero"], jsonValues=[False], text="Valuefalse", checkbox=None
        )
        self.assertFalse(grade(cases["zero"], candidate)["display"])
        candidate.update(jsonValues=[], text="Value0", lock=True)
        self.assertEqual(
            grade(cases["zero"], candidate), {"display": True, "edit_behavior": False}
        )

    def test_portable_json_representation(self):
        _, cases, rows = read_recordings()
        rendered = dict(
            rows["direct"]["array"],
            jsonValues=[],
            text="Value" + json.dumps(cases["array"]["value"]),
        )
        self.assertTrue(grade(cases["array"], rendered)["display"])
        self.assertFalse(grade(cases["array"], rows["parent"]["array"])["display"])

    def test_released_nodes_are_unique_and_complete(self):
        with (HERE / "released.csv").open(newline="") as stream:
            rows = list(csv.DictReader(stream))
        self.assertEqual(len(rows), 85)
        with self.assertRaisesRegex(ValueError, "duplicate"):
            score_released(rows + [rows[0]])
        with self.assertRaisesRegex(ValueError, "ungraded"):
            score_released([dict(rows[0], direct="missing")])


if __name__ == "__main__":
    unittest.main()
