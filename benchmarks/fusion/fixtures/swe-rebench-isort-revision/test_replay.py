import copy
import csv
import hashlib
import io
from pathlib import Path
import tempfile
import unittest

from replay import ROOT, load_json, replay_pool, scores, verified_patch
from transfer import adaptation_results, replay as replay_transfer
from writers import replay as replay_writers


class IsortComposition(unittest.TestCase):
    def setUp(self):
        self.pool = load_json("pool.json")
        self.study = load_json("revisions.json")
        self.rows = list(csv.DictReader(io.StringIO((ROOT / "combinations.csv").read_text())))

    def test_complete_pool_and_shared_failure(self):
        summary = replay_pool(self.pool, self.rows)
        self.assertEqual(summary["programs"], 242)
        self.assertEqual(summary["individual_assertions"], [110, 191, 36, 222, 191, 94, 0])
        self.assertEqual(summary["upstream_target"], 0)
        self.assertEqual((summary["public"], summary["all_callers"]), (110, 83))
        with self.assertRaises(ValueError):
            replay_pool(self.pool, self.rows[:-1])
        with self.assertRaises(ValueError):
            replay_pool(self.pool, self.rows + self.rows[:1])

    def test_capped_revisions_retain_their_anchors(self):
        self.assertEqual(len(self.study["arms"]), 4)
        for row in self.study["arms"].values():
            self.assertEqual(row["disposition"], "truncated")
            self.assertEqual(row["before"], row["after"])
            self.assertEqual(row["edits"], [])
            self.assertEqual(scores(row, self.pool), scores(self.study["originals"][row["anchor"]], self.pool))
        self.assertEqual(hashlib.sha256((ROOT / "caller.py").read_bytes()).hexdigest(), self.study["caller_sha256"])

    def test_original_and_adapted_contributions(self):
        transfer = load_json("transfer.json")
        raw = replay_transfer(transfer, self.pool)
        self.assertTrue(all(not result["joint_solves"] for result in raw.values()))
        self.assertEqual(raw["astraA"]["accepted_by_shown_case_and_helper_controls"], [])
        self.assertEqual(len(raw["astraB"]["accepted_by_shown_case_and_helper_controls"]), 8)
        self.assertEqual(transfer["authors"]["deepseek"]["disposition"], "accounting_failed")
        adapted = load_json("adaptation.json")
        outcome = adaptation_results(adapted, transfer, self.pool)
        self.assertEqual(outcome, {"joint_solves": ["O0", "S0", "S2"], "lost_observations": {}})
        self.assertIsNone(adapted["original_binding_choices"]["selected"])
        self.assertTrue(all(adapted["normalized_choices"]["results"]["11"].values()))
        self.assertEqual(len(transfer["additional_pytest_nodes"]), 52)
        self.assertTrue(all(not failures for failures in adapted["additional_failures"].values()))

    def test_model_authored_transfers_and_gate(self):
        writers = load_json("writers.json")
        transfer = load_json("transfer.json")
        summaries = replay_writers(writers, self.pool, transfer)
        self.assertEqual(len(writers["helpers"]), 6)
        self.assertEqual(sum(row["tariff_micros"] for row in summaries.values()), 118488)
        for summary in summaries.values():
            self.assertEqual(summary["joint_solves"], ["O0", "S0", "S2"])
            self.assertEqual(summary["lost_observations"], {})
        primary = summaries[writers["primary"]]
        self.assertTrue(primary["public_gate"])
        self.assertEqual(primary["prefix_failures_on_O0"], [])
        self.assertEqual(primary["caller_failures_on_O0"], ["no_alias/diagnostics", "no_alias/notes"])
        self.assertEqual(summaries["roundtrip-parentTrace"]["prefix_failures_on_O0"], ["empty_prefix"])
        self.assertFalse(summaries["roundtrip-borrowedPlain"]["public_gate"])
        info = writers["arms"][writers["primary"]]
        self.assertEqual(writers["helpers"][info["after"]]["O0"]["broader_failed"], [])

    def test_writer_replay_rejects_incomplete_or_misbound_evidence(self):
        transfer = load_json("transfer.json")
        for error in ("matrix", "donor", "seal"):
            data = load_json("writers.json")
            primary = data["arms"][data["primary"]]
            if error == "matrix":
                del data["helpers"][primary["after"]]["S4"]
            elif error == "donor":
                primary["before"] = transfer["original_helper_sha256"]
            else:
                data["public_gate"]["borrowedTrace"]["accepted"] = False
            with self.subTest(error=error), self.assertRaises(ValueError):
                replay_writers(data, self.pool, transfer)

    def test_diagnostics_before_formatting(self):
        from caller import cases
        baseline = load_json("unformatted.json")
        self.assertEqual(set(baseline), set(cases()))
        self.assertEqual({name: errors for name, errors in baseline.items() if errors}, {
            "shown": ["absent"], "no_alias": ["absent"], "scoped": ["missing", "should_still_fail"],
        })

    def test_edits_require_the_exact_source_and_result(self):
        start = b"a\nb\nc\n"
        end = b"a\nB\nC\n"
        sha = lambda data: hashlib.sha256(data).hexdigest()
        edit = {"path": "example.py", "start": 2, "end": 3, "replace": "B\nC"}
        row = {"before": {"example.py": sha(start)}, "after": {"example.py": sha(end)}, "edits": [edit]}
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            (source / "example.py").write_bytes(start)
            self.assertIn("+B\n+C", verified_patch(row, source))
            invalid = copy.deepcopy(row)
            invalid["edits"].append(edit)
            with self.assertRaises(ValueError):
                verified_patch(invalid, source)
            (source / "example.py").write_bytes(b"different\n")
            with self.assertRaises(ValueError):
                verified_patch(row, source)


if __name__ == "__main__":
    unittest.main()
