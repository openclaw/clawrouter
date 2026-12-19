import json
import shutil
import tempfile
import unittest
from pathlib import Path

import replay


class OwnershipReplayTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        for name in ("run.json", "patches.json", "observations.json", "released.csv"):
            shutil.copyfile(replay.HERE / name, self.root / name)

    def change(self, name, fn):
        path = self.root / name
        obj = json.loads(path.read_bytes())
        fn(obj)
        path.write_text(json.dumps(obj))

    def test_repeats_the_pre_release_choice(self):
        result = replay.replay(self.root)
        self.assertEqual(result["selected"], "trace")
        self.assertEqual(
            result["programs"]["trace"],
            {"public": 16, "adjacent": 5, "linux": 28, "mac": 28},
        )
        self.assertEqual(result["programs"]["parent"]["linux"], 0)
        self.assertEqual(result["programs"]["parent"]["mac"], 1)
        self.assertEqual(result["arm_programs"]["peer"], "parent")

    def test_rejects_changing_the_delivered_choice(self):
        self.change("run.json", lambda r: r.update(selected="owner"))
        with self.assertRaisesRegex(ValueError, "public gate"):
            replay.replay(self.root)

    def test_scores_invalid_worker_output_as_parent(self):
        self.change("run.json", lambda r: r["program"].update(peer="trace"))
        with self.assertRaisesRegex(ValueError, "fallback"):
            replay.replay(self.root)

    def test_rejects_modified_patch(self):
        self.change("patches.json", lambda p: p.update(trace=p["trace"] + "\n"))
        with self.assertRaisesRegex(ValueError, "changed worker output"):
            replay.replay(self.root)

    def test_keeps_adjacent_expectations_fixed(self):
        self.change(
            "observations.json",
            lambda r: r["trace"]["adjacent"]["open.handle_only"].update(
                expected="different"
            ),
        )
        with self.assertRaisesRegex(ValueError, "inconsistent public cases"):
            replay.replay(self.root)

    def test_keeps_every_released_target(self):
        p = self.root / "released.csv"
        p.write_text("\n".join(p.read_text().splitlines()[:-1]) + "\n")
        with self.assertRaisesRegex(ValueError, "incomplete release module"):
            replay.replay(self.root)


if __name__ == "__main__":
    unittest.main()
