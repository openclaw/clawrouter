import unittest

from replay import evaluate, is_span, select


class SourceSelectionTests(unittest.TestCase):
    def test_supported_minority_keeps_priority(self):
        answers = ["Boston", "Austin", "Austin"]
        self.assertEqual(select(answers, "Boston and Austin", source=True), "Boston")
        self.assertEqual(select(answers, "Boston and Austin", source=False), "Austin")

    def test_unsupported_incumbent_uses_supported_plurality_and_rank(self):
        answers = ["Rome", "The Bronx", "Queens", "queens"]
        self.assertEqual(select(answers, "Brooklyn, the Bronx and Queens", source=True), "Queens")
        self.assertEqual(select(answers[:3], "The Bronx and Queens", source=True), "The Bronx")
        self.assertEqual(select(answers, "Brooklyn", source=True), "Rome")
        self.assertFalse(is_span("The", "The Bronx"))
        self.assertFalse(is_span("sport", "sports"))

    def test_exact_match_and_native_f1_measure_different_things(self):
        rank = ("gpt", "deepseek", "llama", "claude")
        row = dict(passage="Vancouver in Canada", refs={"vancouver"},
                   answers=dict(zip(rank, ["Vancouver, BC", "Vancouver", "Vancouver", "Canada"])),
                   f1=dict(zip(rank, [2/3, 1., 1., 0.])))
        result = evaluate([row], rank)
        self.assertEqual(result["source_calls"], 4)
        self.assertEqual(result["policies"]["source"], dict(exact=1, rescues=1, harms=0, helm_f1=1.))
        self.assertEqual(result["policies"]["gpt"]["helm_f1"], .66667)


if __name__ == "__main__":
    unittest.main()
