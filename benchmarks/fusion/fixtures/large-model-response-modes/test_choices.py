import unittest

from choices import ARMS, paired, read_answer, run_policies


class ChoiceHandoff(unittest.TestCase):
    def test_last_returned_label_must_belong_to_the_question(self):
        self.assertEqual(
            read_answer("Consider (2). Answer (1).", ["1", "2"]),
            {"answer": "1", "multiple": True},
        )
        self.assertEqual(
            read_answer("Compare (A), then ( z ).", ["A", "B"]),
            {"answer": None, "multiple": False},
        )
        self.assertEqual(
            read_answer("(a) and ( A ).", ["A", "B"]),
            {"answer": "A", "multiple": False},
        )

    def test_judges_share_trigger_and_use_distinct_tie_priorities(self):
        arms = {a: {"answer": "A", "multiple": False} for a in ARMS}
        arms["palmyra-creative-122b"]["answer"] = "B"
        arms["deepseek-r1_think"]["answer"] = "C"
        row = {"id": "test", "choices": ["A", "B", "C"], "arms": arms}
        result = run_policies([row])[0]
        self.assertEqual(result["peer_referee"]["answer"], "C")
        self.assertEqual(result["first_priority"]["answer"], "A")
        self.assertEqual(result["same_family_referee"]["answer"], "A")
        self.assertEqual(len(result["peer_referee"]["used"]), 3)
        arms["palmyra-creative-122b"]["answer"] = "A"
        result = run_policies([row])[0]
        self.assertEqual(len(result["peer_referee"]["used"]), 2)
        self.assertEqual(
            result["full_vote"]["answer"], result["peer_referee"]["answer"]
        )

    def test_paired_counts_keep_abstentions_in_the_denominator(self):
        rows = [{"gold": "A"}, {"gold": "B"}]
        routes = [
            {"base": {"answer": None}, "new": {"answer": "A"}},
            {"base": {"answer": "B"}, "new": {"answer": None}},
        ]
        self.assertEqual(
            paired(rows, routes, "base", "new"),
            {"rescues": 1, "losses": 1, "ties": 0, "paired_p": 1.0},
        )
