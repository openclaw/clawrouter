import unittest

from consensus_audit import ambiguity, summarize


class PolicyTests(unittest.TestCase):
    def test_similar_agreed_choice_can_admit_an_unoffered_answer(self):
        rows = [
            {
                "id": str(i),
                "gold": ["B"],
                "answers": ["A", "A", "B"],
                "options": ["red dog", "red dog eats", "water", "bird"]
                if i == 4
                else ["a", "b", "c", "d"],
            }
            for i in range(10)
        ]
        rows.append(
            {
                "id": "extra",
                "gold": ["D"],
                "answers": ["A", "C", "D"],
                "options": ["a", "b", "c", "d"],
            }
        )
        out = summarize(rows)
        self.assertEqual(
            (out["audits"], out["audited_route"], out["audit_rescues"]), (1, 2, 1)
        )
        self.assertEqual(out["uniform_expected_net"], 1)
        self.assertEqual((out["route_calls"], out["audited_calls"]), (23, 24))
        rows[4]["gold"] = ["A"]
        self.assertEqual(summarize(rows)["audit_harms"], 1)

    def test_empty_word_sets_and_missing_proposals(self):
        self.assertEqual(ambiguity(["!", "?", ".", ":"], "A"), 0)
        out = summarize(
            [
                {
                    "id": "x",
                    "gold": ["D"],
                    "answers": [None, None, None],
                    "options": ["a", "b", "c", "d"],
                }
            ]
        )
        self.assertEqual(
            (out["agreements"], out["all_three_wrong"], out["route_calls"]), (0, 1, 3)
        )
