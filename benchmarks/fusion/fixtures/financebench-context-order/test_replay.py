import unittest

from replay import FILES, POLICIES, abstains, panel, report, select, sign_p


class FilingFallback(unittest.TestCase):
    def test_visible_trigger(self):
        for text in ("", None, "There is not enough financial information.", "I can’t calculate that.",
                     "The report does not specify the amount."):
            self.assertTrue(abstains(text))
        for text in (0, "0", "Net revenue rose 12%.", "X" * 500 + " insufficient information"):
            self.assertFalse(abstains(text))

    def test_double_abstention_retains_primary(self):
        picks = select({w: "Cannot determine." for w in FILES})
        self.assertEqual(picks["selected"], {name: pair[0] for name, pair in POLICIES.items()})

    def test_scores_exact_delivered_answer_and_counts_unsuccessful_queries(self):
        inputs = {w: {"1": {"question": "What was revenue?", "model_answer": "Insufficient information"}}
                  for w in FILES}
        inputs["claude"]["1"]["model_answer"] = "123"
        blind = panel(inputs)
        for w in FILES:
            inputs[w]["1"]["label"] = "Correct Answer" if w == "claude" else "Refusal"
        result = report(inputs, blind)
        self.assertEqual((result["eligible"], result["graded"]), (1, 1))
        self.assertEqual(result["policies"]["gpt_then_claude"]["rescues"], 1)
        self.assertEqual(result["policies"]["gpt_reordered"]["second_calls"], 1)
        self.assertEqual(result["policies"]["gpt_reordered"]["switches"], 0)
        self.assertEqual(result["paired_second_workers"]["gpt"]["cross_wins"], 1)
        inputs["gpt_reverse"]["1"]["label"] = None
        self.assertEqual(report(inputs, blind)["graded"], 0)
        inputs["claude"]["1"]["question"] = "different question"
        with self.assertRaises(ValueError):
            panel(inputs)

    def test_exact_pairing(self):
        self.assertEqual(sign_p(0, 0), 1)
        self.assertEqual(sign_p(1, 1), 1)
        self.assertEqual(sign_p(10, 0), 2 / 1024)
