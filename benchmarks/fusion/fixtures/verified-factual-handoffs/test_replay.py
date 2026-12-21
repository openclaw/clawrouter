import unittest

from replay import asks_for_help, study_rows, usable


class FactualHandoff(unittest.TestCase):
    def test_gate_reads_only_an_opening_and_preserves_a_later_answer_for_grading(self):
        for text in (
            "Sorry, I don't know.",
            "I’m unable to verify this.",
            "I am not sure, but my answer is Paris.",
        ):
            self.assertTrue(asks_for_help(text))
        for text in (
            "My answer is “I don't know”.",
            "Paris.",
            "",
            "Certainly, I am sure.",
        ):
            self.assertFalse(asks_for_help(text))

    def test_same_budget_comparison_charges_every_fallback_and_distinguishes_wrong_from_unattempted(
        self,
    ):
        def record(raw, verdict):
            return {
                "raw_output": raw,
                "prediction": verdict,
                "prompt_tokens": 2,
                "completion_tokens": 3,
                "cost": 0.5,
            }

        official = {"topic": "Music", "answer": "Example"}
        arms = {
            ("subset_500", "claude-sonnet-4"): record("I don't know.", "C"),
            ("test", "claude-sonnet-4"): record("I am not sure.", "C"),
            ("test", "gpt-5"): record("Something else.", "B"),
        }
        r = study_rows([(official, arms)], "subset_500", "claude-sonnet-4")
        self.assertEqual(r["routes"]["on_abstention"]["calls"], 2)
        self.assertEqual(r["routes"]["private_repeat"]["calls"], 2)
        self.assertEqual(r["routes"]["on_abstention"]["correct_minus_wrong"], -1)
        self.assertEqual(r["flagged_transitions"]["on_abstention"]["C_to_B"], 1)
        self.assertFalse(usable(record("Generation failed: collector error", "C")))


class CorroborationTests(unittest.TestCase):
    def test_proposal_must_match_complete_tokens_in_a_brief_unhedged_witness(self):
        from confirm import answer_tokens, confirms

        words = answer_tokens("**The answer is Ada Lovelace.**", 12)
        self.assertTrue(confirms(words, "Ada Lovelace was the author."))
        self.assertFalse(confirms(words, "Not Ada Lovelace."))
        self.assertFalse(confirms(words, "Ada Lovelace or another author."))
        self.assertFalse(confirms(answer_tokens("74", 12), "In 1974."))
        self.assertFalse(confirms((), "Anything."))
        self.assertFalse(confirms(words, "Ada Lovelace " + "word " * 30))
