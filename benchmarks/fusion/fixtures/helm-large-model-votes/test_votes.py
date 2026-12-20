import unittest
from votes import choose, evaluate, MODELS, SUBJECTS


class VoteTests(unittest.TestCase):
    def test_ties_follow_first_tied_nonabstaining_member(self):
        self.assertEqual(choose([None, "D", "B"]), "D")
        self.assertEqual(choose(["A", "B", "B", "C", "C"]), "B")
        self.assertIsNone(choose([None, None]))

    def test_multi_reference_stays_in_official_sensitivity(self):
        rows = [{"subject": s, "gold": ["B"], "answers": dict.fromkeys(MODELS, "B")} for s in SUBJECTS]
        rows.append({**rows[0], "gold": ["A", "C"]})
        score = evaluate(rows)
        self.assertEqual(score["multi_reference_items"], 1)
        self.assertEqual(score["unique_reference"]["all"]["questions"], 4)
        self.assertEqual(score["all_official"]["all"]["questions"], 5)
        self.assertEqual(score["all_official"]["all"]["dense"]["correct"], 4)
