import unittest
from decimal import Decimal
from urllib.error import HTTPError

from agreement import digest, observe, score


class PatchAgreementTest(unittest.TestCase):
    def test_only_verifies_candidates_with_matching_nonempty_metadata(self):
        issues = ["matched", "missing", "empty", "size", "etag", "collision", "changed"]
        a = {i: (f"opus/{i}", 3, "tag") for i in issues}
        b = {i: (f"gpt/{i}", 3, "tag") for i in issues if i != "missing"}
        b["empty"] = ("gpt/empty", 0, "other")
        b["size"] = ("gpt/size", 5, "tag")
        b["etag"] = ("gpt/etag", 3, "other")
        reads = []

        def read(record):
            key = record[0]
            reads.append(key)
            if key == "gpt/changed":
                raise HTTPError(key, 412, "changed", {}, None)
            return b"xyz" if key == "gpt/collision" else b"abc"

        snapshot = observe(issues, {"opus": a, "gpt": b}, read)
        self.assertEqual(snapshot["agreements"], {"matched": digest(b"abc")})
        self.assertEqual(snapshot["abstentions"], {"empty": 1, "missing": 1, "unmatched": 3, "unverified": 1})
        self.assertEqual(reads, ["opus/matched", "gpt/matched", "opus/collision", "gpt/collision",
                                 "opus/changed", "gpt/changed"])

    def test_scores_selected_gpt_and_charges_both_original_attempts(self):
        ids = ["one", "two", "three"]
        snapshot = {"issuesSha256": digest("\n".join(sorted(ids)).encode()),
                    "abstentions": {"unmatched": 1}, "agreements": {"one": "a" * 64, "two": "b" * 64}}
        models = {model: {i: {"resolved": i in solved, "cost": Decimal(cost)} for i in ids}
                  for model, solved, cost in [("opus", ids, "2"), ("gpt", ["one"], "1.5"),
                                              ("newer", ["two", "three"], "3.1")]}
        result = score(models, ids, snapshot)
        self.assertEqual([result[k] for k in ("resolved", "rescued", "regressed", "earlyExits", "thirdAttempts")],
                         [2, 1, 1, 2, 1])
        self.assertEqual(result["thirdCost"], Decimal("3.1"))
        self.assertEqual(result["policyCost"], Decimal("13.6"))
        self.assertEqual(result["alwaysRunThreeCost"], Decimal("19.8"))
        with self.assertRaises(ValueError):
            score(models, ids[:-1], snapshot)
        snapshot["agreements"]["one"] = None
        with self.assertRaisesRegex(ValueError, "invalid patch fingerprint"):
            score(models, ids, snapshot)
