import unittest

from number_edits import evaluate, predictions


class NumberEditsTest(unittest.TestCase):
    def test_replace_one_number_preserving_incumbent(self):
        arms = predictions("17 días", "within 20 days  please", "respond within 17 days only")
        self.assertEqual(arms["local_peer"], "within 17 days  please")
        self.assertEqual(arms["source_only"], arms["local_peer"])
        self.assertNotEqual(arms["local_peer"], arms["swap"])

    def test_peer_supplies_an_insertion(self):
        arms = predictions("17 días", "act within days please", "reply within 17 days exactly")
        self.assertEqual(arms["local_peer"], "act within 17 days please")
        self.assertEqual(arms["source_only"], arms["incumbent"])

    def test_require_unique_anchor_and_ordered_peer_evidence(self):
        for first, second in [
            ("within days or within days", "within 17 days"),
            ("within days", "within 17 days or within 17 days"),
            ("within days", "within 17 days after 3"),
            ("within -20 days", "within 17 days"),
            ("within days", "within 18 days"),
            ("within\ndays", "within 17 days"),
            ("within days", "within\n17 days"),
        ]:
            self.assertEqual(predictions("17", first, second)["local_peer"], first)
        self.assertEqual(predictions("1 2", "1", "2 1")["swap"], "1")

    def test_source_only_abstains_on_multiple_errors_and_reordered_numbers(self):
        for source, first in [("9,5", "9 5"), ("1 2", "2 1"), ("1 2", "2 2")]:
            self.assertEqual(predictions(source, first, source)["source_only"], first)

    def test_reference_can_disagree_with_a_source_backed_edit(self):
        rows = [("a", [("17", "within 20 days", "within 17 days", "within 20 days"),
                        ("1", "first", "second", None)]), ("b", None)]
        result = evaluate(rows, reverse=False)
        self.assertEqual(result["coverage"]["misaligned_documents"], 1)
        self.assertEqual(result["coverage"]["ungraded_paragraphs"], 1)
        self.assertEqual(result["arms"]["local_peer"]["number_regressions"], 1)
        self.assertEqual(result["arms"]["local_peer"]["worsened_docs"], 1)


if __name__ == "__main__":
    unittest.main()
