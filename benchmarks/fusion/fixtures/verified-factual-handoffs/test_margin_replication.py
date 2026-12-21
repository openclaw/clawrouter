import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from choice_margin import fit, project_choice
from margin_replication import unique_panels
from resolve_margin_batch import main, prepare, run
from test_batch_order import packet
from test_choice_margin import Reader


class MarginReplicationTests(unittest.TestCase):
    def test_calibrated_mode_rejects_null_before_reading_packets(self):
        with TemporaryDirectory() as directory:
            calibration = Path(directory) / "calibration.json"
            calibration.write_text('{"policy": null}')
            argv = [
                "resolve_margin_batch.py",
                "acquire",
                str(Path(directory) / "packets.json"),
                str(Path(directory) / "reads.jsonl"),
                "--quota",
                "0",
                "--calibration",
                str(calibration),
            ]
            with (
                patch.object(sys, "argv", argv),
                self.assertRaisesRegex(ValueError, "invalid routing policy"),
            ):
                main()

    def test_raw_allocation_can_select_a_close_agreement_over_a_confident_dispute(self):
        packets = [{**packet("one"), "preferred": "b"}, packet("two")]
        policy = fit(
            [
                ({"choice": "b", "preferred": "b", "kind": "exact", "margin": 1}, -1),
                ({"choice": "b", "preferred": "a", "kind": "exact", "margin": 4}, 1),
            ]
        )
        plans = prepare(packets, None, 1)

        def reader():
            j = Reader()
            for (_, (stage, _)), m in zip(plans, [0.02, 4], strict=True):
                r = j.ask(
                    stage[0],
                    project=lambda data, labels=stage[1]: project_choice(data, labels),
                )
                r["projection"]["margin"] = m
            return j

        out = run(plans, reader(), policy=None, quota=1)
        self.assertEqual(out["allocation"], "margin")
        self.assertEqual([x["escalated"] for x in out["results"]], [True, False])
        self.assertEqual((out["dense_packets"], out["usage"]["calls"]), (1, 3))
        fitted = run(plans, reader(), policy=policy, quota=1)
        self.assertNotIn("allocation", fitted)
        self.assertEqual([x["escalated"] for x in fitted["results"]], [False, True])

    def test_replication_rejects_partial_names_or_reused_text(self):
        def case(name, before):
            return SimpleNamespace(name=name, before=before, mention="x", after="")

        unique_panels(
            [[case("n", "a"), case("n", "b")], [case("o", "c"), case("o", "d")]]
        )
        for panel in (
            [case("o", "a"), case("o", "d")],
            [case("p", "c")],
            [case("n", "c"), case("n", "d")],
        ):
            with self.assertRaisesRegex(ValueError, "overlapping"):
                unique_panels([[case("n", "a"), case("n", "b")], panel])
