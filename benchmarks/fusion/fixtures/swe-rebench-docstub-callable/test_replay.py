import copy
import unittest

import qualify
import replay


class DocstubReplay(unittest.TestCase):
    def test_observed_selection_and_oracle(self):
        result = replay.replay()
        self.assertEqual(
            result,
            {
                "selected": "direct",
                "selected_resolved": False,
                "any_eligible_resolved": False,
                "reference_resolved": True,
                "known_tariff_micros": 29879,
                "unresolved_micros": 219040,
            },
        )

    def test_selection_uses_only_visible_inputs_and_eligible_patches(self):
        run = replay.read("run.json")
        records = replay.read("observations.json")
        altered = copy.deepcopy(records)
        altered.pop("reference")
        for record in altered.values():
            record.pop("failed_selectors")
            del record["probe_failures"]["hidden"], record["probe_failures"]["natural"]
        self.assertEqual(replay.choose(run, altered), "direct")
        altered["direct"]["probe_failures"]["selection"] = [run["sources"]["public"][0]]
        self.assertEqual(replay.choose(run, altered), "fresh")

    def test_all_writers_missing_the_required_case_returns_parent(self):
        run = replay.read("run.json")
        records = replay.read("observations.json")
        for actor in run["eligible"]:
            records[actor]["probe_failures"]["selection"] = [
                run["sources"]["public"][0]
            ]
        self.assertEqual(replay.choose(run, records), "parent")

    def test_writer_and_critic_controls(self):
        run = replay.read("run.json")
        calls = {call["role"]: call for call in run["calls"]}
        self.assertEqual(calls["direct"]["wire_sha256"], calls["fresh"]["wire_sha256"])
        self.assertNotEqual(run["patch_sha256"]["direct"], run["patch_sha256"]["fresh"])
        self.assertIsNone(run["sources"]["critic"])
        self.assertIsNone(calls["critic"]["tariff_micros"])
        self.assertEqual(len(run["sources"]["peercritic"]), 4)
        self.assertEqual(len(replay.selection_inputs(run)), 14)
        self.assertEqual(
            run["patch_sha256"]["parent"], run["patch_sha256"]["independent"]
        )

    def test_raw_counts_and_released_labels_are_separate(self):
        log = "PASSED tests/t.py::test_x[int, str]\nPASSED tests/t.py::test_x[int, bytes]\nXFAIL tests/t.py::test_old\n"
        self.assertEqual(
            qualify.grade_log(log, ["tests/t.py::test_x[int,"]),
            ([], {"PASSED": 2, "XFAIL": 1}),
        )
        with self.assertRaisesRegex(ValueError, "missing"):
            qualify.grade_log(log, ["tests/t.py::uncollected"])

    def test_post_release_grid_and_cli(self):
        grid = replay.read("shape_diagnosis.json")
        self.assertEqual(len(grid["inputs"]), 12)
        self.assertEqual(grid["accepted"]["direct"], grid["accepted"]["fresh"])
        self.assertEqual(
            set(grid["accepted"]["reference"]) - set(grid["accepted"]["direct"]),
            {
                name + "[...]"
                for name in ("Callable", "Callback", "Handler", "pkg.Adapter")
            },
        )
        records = replay.read("observations.json")
        self.assertTrue(records["parent"]["cli"]["bad_accepted"])
        for actor in ("direct", "fresh", "reference"):
            self.assertTrue(records[actor]["cli"]["good_accepted"])
            self.assertTrue(records[actor]["cli"]["bad_rejected_for_callback"])


if __name__ == "__main__":
    unittest.main()
