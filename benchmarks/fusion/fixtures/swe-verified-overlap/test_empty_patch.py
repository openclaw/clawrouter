import unittest
from decimal import Decimal
from urllib.error import HTTPError

from empty_patch import collect_statuses, compare_fallbacks, evaluate, validate_statuses


class EmptyPatchTest(unittest.TestCase):
    def test_only_verified_empty_primary_triggers_and_all_fallbacks_are_paid(self):
        ids = ["empty-a", "empty-b", "missing", "changed", "nonempty"]
        records = {i: (i, int(i == "nonempty"), "tag") for i in ids if i != "missing"}
        reads = []

        def read(record):
            reads.append(record[0])
            if record[0] == "changed":
                raise HTTPError("changed", 412, "changed", {}, None)
            return b""

        statuses = collect_statuses(ids, records, read)
        self.assertEqual(reads, ["changed", "empty-a", "empty-b"])
        self.assertEqual(statuses, {"empty": ["empty-a", "empty-b"], "missing": ["missing"],
                                    "unverified": ["changed"]})
        validate_statuses(ids, statuses)
        primary = {i: {"resolved": i == "nonempty", "cost": Decimal("1.1")} for i in ids}
        fallback = {i: {"resolved": i != "empty-b", "cost": Decimal("0.7")} for i in ids}
        self.assertEqual(evaluate(ids, primary, fallback, statuses), {
            "issues": 5, "unknown": 2, "fallbacks": 2, "rescued": 1, "regressed": 0,
            "soloResolved": 1, "resolved": 2, "soloCost": Decimal("5.5"), "extraCost": Decimal("1.4"),
            "cost": Decimal("6.9"), "alwaysRunBothCost": Decimal("9")})
        alternate = {i: {"resolved": i == "empty-b", "cost": Decimal("1")} for i in ids}
        paired = compare_fallbacks(ids, primary, fallback, alternate, statuses)
        self.assertEqual((paired["onlyGptRescues"], paired["onlyAlternateOpusRescues"]), (1, 1))
        self.assertEqual(paired["alternateOpus"]["cost"], Decimal("7.5"))
        statuses["missing"].append("empty-a")
        with self.assertRaisesRegex(ValueError, "overlapping"):
            validate_statuses(ids, statuses)
