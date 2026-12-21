import tempfile
import unittest
from pathlib import Path

from margin_transfer import reserve_slots, verified_policy, widening_rank
from margin_trials import ORDERS
from serving_crossover import campaign_state, digest


class MarginTransferTests(unittest.TestCase):
    def test_reserve_uses_rank_then_hash_within_budget(self):
        p = {"ranking": list("abcdefghijklmnop"), "lexical_winners": ["l", "i"]}
        self.assertEqual(widening_rank(p), 9)
        self.assertIsNone(widening_rank({**p, "lexical_winners": ["a", "n"]}))
        self.assertEqual(
            reserve_slots([10, None, 9, 9], ["c", "b", "h", "a"], 2), {2, 3}
        )
        self.assertEqual(reserve_slots([10, None, 9, 9], ["c", "b", "h", "a"], 1), {3})
        self.assertEqual(reserve_slots([11, None], ["c", "b"], 0), set())

    def test_fixed_policy_hash_binds_tight_budget_comparison(self):
        fit = {"policy": {"version": 1}}
        campaign = {"context": {"policy_sha256": digest(fit)}}
        self.assertEqual(verified_policy(fit, campaign), fit["policy"])
        with self.assertRaisesRegex(ValueError, "calibration"):
            verified_policy({"policy": {"version": 2}}, campaign)

    def test_campaign_binds_context_and_exact_trial_inventory(self):
        tags = [f"{i}-{a}" for i, o in enumerate(ORDERS, 1) for a in o]
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            header, fresh = campaign_state(
                d, "acquire", None, tags=tags, context={"fit": "one"}
            )
            self.assertTrue(fresh)
            self.assertEqual(header["context"], {"fit": "one"})
            for tag in tags:
                for suffix in (
                    ".start.json",
                    ".finish.json",
                    ".jsonl",
                    ".jsonl.sha256",
                ):
                    (d / (tag + suffix)).touch()
            self.assertFalse(
                campaign_state(d, "replay", "pin", tags=tags, context={"fit": "one"})[1]
            )
            with self.assertRaisesRegex(ValueError, "context"):
                campaign_state(d, "acquire", None, tags=tags, context={"fit": "two"})
            (d / (tags[0] + ".finish.json")).unlink()
            with self.assertRaisesRegex(ValueError, "incomplete"):
                campaign_state(d, "acquire", None, tags=tags, context={"fit": "one"})
