import json
import shutil
import tempfile
import unittest
from pathlib import Path

import replay
from field_probe import added_names


class OutputReplayTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("run", "patches", "upstream", "observations"):
            shutil.copyfile(replay.HERE / f"{name}.json", self.root / f"{name}.json")

    def change(self, name, edit):
        path = self.root / f"{name}.json"
        data = json.loads(path.read_bytes())
        edit(data)
        path.write_text(json.dumps(data))

    def test_control_and_repairs(self):
        report = replay.replay(self.root)
        self.assertEqual(report["selected"], "direct")
        self.assertEqual(report["fixed_witnesses"], [])
        for actor in ("direct", "fresh", "neutralrevision", "namerevision"):
            rows = report["results"][actor]
            self.assertEqual(
                [rows[k] for k in ("public", "hidden", "fix", "preserve", "audit")],
                [6, 8, 1, 16, 78],
            )
            self.assertEqual(
                [rows["names"], rows["transfer"]],
                [2, 2] if actor.endswith("revision") else [0, 1],
            )
        self.assertEqual(report["initial_estimated_micros"], 79392)
        self.assertEqual(report["follow_up_estimated_micros"], 73648)

    def test_diagnostic_cannot_select_a_different_initial_patch(self):
        self.change(
            "observations",
            lambda d: d["direct"].update(hidden="0" * 8, names=["error", "error"]),
        )
        self.assertEqual(replay.replay(self.root)["selected"], "direct")

    def test_missing_label(self):
        self.change("upstream", lambda d: d["labels"].pop(next(iter(d["labels"]))))
        with self.assertRaisesRegex(ValueError, "released roster"):
            replay.replay(self.root)

    def test_retry_and_digest_checks(self):
        self.change("patches", lambda d: d.update(direct="corrupt"))
        with self.assertRaisesRegex(ValueError, "patch digest"):
            replay.replay(self.root)
        self.change("run", lambda d: d["calls"][1].update(request_sha256="other"))
        with self.assertRaisesRegex(ValueError, "control messages"):
            replay.replay(self.root)

    def test_identifier_extraction_uses_code_and_excludes_existing_literals(self):
        original = 'x = "known"'
        left = original + '\ny = "field_a"\n# "unused"'
        right = 'y = ("field_b","field_a","not an identifier")'
        self.assertEqual(added_names(original, [left, right]), ["field_a", "field_b"])


if __name__ == "__main__":
    unittest.main()
