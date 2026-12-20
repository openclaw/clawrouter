import unittest

from replay import replay, select


class ArrivalFactsTest(unittest.TestCase):
    def test_a_source_can_confirm_only_an_available_candidate(self):
        row = dict(gemini="1", perplexity="2", doubao="2", world_bank="3")
        self.assertEqual(select(row)["source_checked_pool"], "1")
        row["world_bank"] = "2"
        self.assertEqual(select(row)["source_checked_pool"], "2")
        row["world_bank"] = row["doubao"] = row["perplexity"] = ""
        self.assertEqual(select(row)["source_checked_pool"], "1")
        self.assertEqual(select(row)["majority"], "")

    def test_reference_is_not_a_selector_input(self):
        row = dict(gemini="", perplexity="2", doubao="1", world_bank="")
        self.assertEqual(select(row)["majority_then_first"], "2")
        self.assertEqual(select({**row, "reference": "2"}), select({**row, "reference": "1"}))

    def test_pinned_results(self):
        scores = replay()
        frontier = scores["o3_gemini_qwen"]["all_countries"]
        self.assertEqual(frontier["scores"]["source_checked_pool"], {"exact": 72, "wrong": 32})
        self.assertEqual(frontier["scores"]["o3"]["exact"], 65)
        self.assertEqual(frontier["scores"]["qwen"]["missing"], 14)
        self.assertEqual(frontier["checked_vs_incumbent"], {"rescues": 7, "harms": 0, "wrong_to_wrong": 3})
        scores = scores["gemini_perplexity_doubao"]
        common = scores["all_countries"]
        self.assertEqual(common["cells"], 104)
        self.assertEqual(common["scores"]["source_only"], {"exact": 99, "wrong": 4, "missing": 1})
        self.assertEqual(common["scores"]["source_checked_pool"], {"exact": 44, "wrong": 60})
        self.assertEqual(common["scores"]["majority_then_first"]["exact"], 28)
        self.assertEqual(common["checked_vs_incumbent"], {"rescues": 16, "harms": 0, "wrong_to_wrong": 3})
        self.assertEqual(scores["all_available"]["cells"], 140)
        self.assertEqual(scores["all_available"]["scores"]["source_checked_pool"]["exact"], 58)


if __name__ == "__main__":
    unittest.main()
