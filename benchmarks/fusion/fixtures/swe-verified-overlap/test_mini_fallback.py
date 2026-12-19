from decimal import Decimal
import unittest

from agreement import digest
from mini_fallback import MINI, score


class MiniFallbackTest(unittest.TestCase):
    def test_retry_uses_the_first_models_status_and_charges_the_selected_donor(self):
        ids = ["a", "b", "c"]
        models = {m: {i: {"resolved": i == success, "cost": Decimal(cost)} for i in ids}
                  for m, success, cost in [("mini", "b", "1"), ("opus", "a", "3"), ("gpt", "c", "2")]}
        fingerprint = digest("\n".join(ids).encode())
        mini = {"submission": MINI, "issuesSha256": fingerprint,
                "statuses": {"empty": ["a"], "missing": ["c"], "unverified": []}}
        larger = {"issuesSha256": fingerprint,
                  "cohorts": {"february": {"empty": ["b"], "missing": [], "unverified": []}}}
        result = score(models, ["a"], mini, larger)
        rows = result["all"]["fallback"]
        self.assertEqual((rows["mini_then_opus"]["resolved"], rows["mini_then_opus"]["cost"]), (2, 6))
        self.assertEqual((rows["mini_then_gpt"]["resolved"], rows["mini_then_gpt"]["cost"]), (1, 5))
        self.assertEqual((rows["opus_then_mini"]["resolved"], rows["opus_then_mini"]["cost"]), (2, 10))
        self.assertEqual(rows["mini_then_opus"]["unknown"], 1)
        self.assertEqual(result["replication"]["fallback"]["mini_then_opus"]["fallbacks"], 0)
        mini["submission"] = "different model"
        with self.assertRaisesRegex(ValueError, "wrong source"):
            score(models, ["a"], mini, larger)
