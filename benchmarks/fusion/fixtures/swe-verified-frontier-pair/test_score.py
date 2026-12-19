import importlib.util
from decimal import Decimal
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("score", Path(__file__).with_name("score.py"))
score = importlib.util.module_from_spec(spec)
spec.loader.exec_module(score)


class EffortSelectionTest(unittest.TestCase):
    def test_learns_on_training_and_charges_executed_attempts(self):
        train = ["a", "b", "c", "d"]
        test = ["e", "f"]
        arms = {"opus": {}, "gpt": {}}
        for task, struggle in zip(train + test, [False, False, True, True, False, True], strict=True):
            arms["opus"][task] = {"resolved": not struggle, "api_calls": 8 if struggle else 2, "cost": Decimal("1")}
            arms["gpt"][task] = {"resolved": struggle, "api_calls": 2 if struggle else 8, "cost": Decimal("2")}
        for mode, expected_cost in [("cascade", 4), ("paired", 6)]:
            with self.subTest(mode=mode):
                selected = score.fit_effort(arms, "opus", train, test, mode)
                self.assertIsNotNone(selected["threshold"])
                self.assertEqual(selected["test"], {"resolved": 2, "publishedRunCostUSD": expected_cost,
                                                   "switched": 1, "recovered": 1, "lost": 0})
                # Changing held-out outcomes must affect grading only.
                arms["gpt"]["f"]["resolved"] = False
                changed = score.fit_effort(arms, "opus", train, test, mode)
                self.assertEqual(selected["threshold"], changed["threshold"])
                self.assertEqual(selected["train"], changed["train"])
                self.assertEqual(changed["test"]["resolved"], 1)
                arms["gpt"]["f"]["resolved"] = True

    def test_match_entire_roster(self):
        with self.assertRaisesRegex(ValueError, "unpaired"):
            score.evaluate({"a": {}}, {"b": {}})


if __name__ == "__main__":
    unittest.main()
