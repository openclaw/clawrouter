import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from local_receipts import key, validate_receipt
from resolve_entity import prepare_batch, run_batch
from serving_crossover import campaign_state


def packet(mention):
    return {
        "mention": mention,
        "before": "",
        "after": "",
        "preferred": "a",
        "candidates": [{"id": x, "title": x.upper()} for x in ("a", "b")],
    }


class Reader:
    def __init__(self):
        self.done = {}
        self.fresh = []

    def ask(self, req):
        k = key(req)
        if k not in self.done:
            self.fresh.append(k)
            self.done[k] = {
                "key": k,
                "model": req["model"],
                "answer": json.dumps({"choice": "C1"}),
                "stop": "stop",
                "prompt_tokens": 5,
                "output_tokens": 1,
                "elapsed_ns": 2,
            }
        return self.done[k]


class BatchOrderTests(unittest.TestCase):
    def setUp(self):
        self.plans = prepare_batch(
            [packet("one"), packet("two")], "qwen_handoff", False
        )

    def run_schedule(self, reader, order, plans=None):
        return run_batch(
            self.plans if plans is None else plans,
            reader,
            strategy="qwen_handoff",
            order=order,
        )

    def test_order_and_duplicate_requests(self):
        serial, grouped = Reader(), Reader()
        keys = [[key(req) for req, _ in stages] for _, stages in self.plans]
        a, b = keys
        first = self.run_schedule(serial, "packet")
        second = self.run_schedule(grouped, "grouped")
        self.assertEqual(serial.fresh, [*a, *b])
        self.assertEqual(grouped.fresh, [a[0], b[0], a[1], b[1]])
        self.assertEqual(first["results"], second["results"])
        alias = packet("one")
        alias.update(
            preferred="x",
            candidates=[{"id": i, "title": t} for i, t in [("x", "A"), ("y", "B")]],
        )
        plans = prepare_batch([packet("one"), alias], "qwen_handoff", False)
        out = self.run_schedule(Reader(), "grouped", plans)
        self.assertEqual([r["candidate_id"] for r in out["results"]], ["a", "x"])
        self.assertEqual(out["usage"]["calls"], 2)
        self.assertEqual([r["usage"]["calls"] for r in out["results"]], [2, 2])

    def test_rejects_different_measured_order_before_dispatch(self):
        j = Reader()
        self.run_schedule(j, "packet")
        j.ask = Mock(side_effect=AssertionError)
        with self.assertRaisesRegex(ValueError, "order"):
            self.run_schedule(j, "grouped")
        j.ask.assert_not_called()

    def test_malformed_and_nonprefix_cached_receipts_fail_before_dispatch(self):
        req = self.plans[1][1][0][0]
        for damage in ("model", "elapsed_ns", "order"):
            j = Reader()
            r = j.ask(req)
            if damage == "model":
                r["model"] = self.plans[0][1][1][0]["model"]
            if damage == "elapsed_ns":
                del r["elapsed_ns"]
            j.ask = Mock(side_effect=AssertionError)
            with self.assertRaises(ValueError):
                self.run_schedule(j, "grouped")
            j.ask.assert_not_called()

    def test_partial_prefix_reuses_first_request(self):
        j = Reader()
        j.ask(self.plans[0][1][0][0])
        result = self.run_schedule(j, "grouped")
        self.assertEqual((len(j.fresh), result["usage"]["calls"]), (4, 4))

    def test_native_timings_allow_older_journals_and_reject_bad_units(self):
        r = Reader().ask(self.plans[0][1][0][0])
        validate_receipt(r)
        validate_receipt({**r, "native_ns": {"load_duration": 0}})
        for field in ({"load_duration": True}, {"load_duration": -1}, {"seconds": 1}):
            with self.assertRaisesRegex(ValueError, "timings"):
                validate_receipt({**r, "native_ns": field})

    def test_campaign_acquisition_requires_a_fresh_inventory(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for orphan in (
                "2-serial.start.json",
                "1-direct.jsonl.sha256",
                "measurement.sha256",
            ):
                path = root / orphan
                path.touch()
                with self.assertRaisesRegex(ValueError, "incomplete"):
                    campaign_state(root, "acquire", None)
                self.assertFalse((root / "campaign.json").exists())
                path.unlink()
            header, fresh = campaign_state(root, "acquire", None)
            self.assertTrue(fresh)
            self.assertEqual(len(header["source_sha256"]), 64)
            with self.assertRaisesRegex(ValueError, "incomplete"):
                campaign_state(root, "acquire", None)

    def test_complete_legacy_inventory_replays_without_starting_a_campaign(self):
        from serving_crossover import ORDERS

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for i, order in enumerate(ORDERS, 1):
                for arm in order:
                    for suffix in (
                        ".start.json",
                        ".finish.json",
                        ".jsonl",
                        ".jsonl.sha256",
                    ):
                        (root / f"{i}-{arm}{suffix}").touch()
            self.assertEqual(campaign_state(root, "replay", "pinned"), (None, False))
            (root / "1-direct.finish.json").unlink()
            with self.assertRaisesRegex(ValueError, "incomplete"):
                campaign_state(root, "acquire", None)
