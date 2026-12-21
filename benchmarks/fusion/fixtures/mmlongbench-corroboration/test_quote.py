import unittest

from quote import PassageIndex, read_with_evidence, witness, words


class QuoteTests(unittest.TestCase):
    def test_rank_with_question_only_and_mark_original_sources(self):
        index = PassageIndex(["admissions tuition overseas bursaries Paris scholarship",
                              "library membership issues reading rooms London"])
        question = "Where are the overseas tuition bursaries?"
        selected = index.retrieve(question)
        self.assertEqual(len(selected), 1)
        self.assertTrue(witness("Paris", set(words(question)), selected))
        self.assertFalse(witness("London", set(words(question)), selected))
        def unused():
            self.fail("unused reader called")
        self.assertEqual(read_with_evidence(question, selected, [lambda: "Paris", unused, unused]), (0, 1))
        self.assertEqual(read_with_evidence(question, selected, [lambda: "London", lambda: "Paris", unused]), (1, 2))
        self.assertEqual(read_with_evidence(question, [], [lambda: "London", unused, unused]), (0, 1))

    def test_quote_requires_boundaries_and_excludes_generic_or_copied_values(self):
        passage = [" parisian tuition waiver 2025 yes failed to extract "]
        for value in ["Paris", "2025", "yes", "Failed to extract", "tuition waiver", "['Paris']"]:
            self.assertFalse(witness(value, set(words("tuition waiver")), passage))
        for value in ["12.5", "1,000", "−12.5", "1e3", "1 000", ".25"]:
            self.assertFalse(witness(value, set(), [" " + " ".join(words(value)) + " "]))
        self.assertTrue(witness("Tuition Waiver", set(words("Which benefit?")), passage))

    def test_empty_or_weakly_related_pages_produce_no_passage(self):
        self.assertEqual(PassageIndex(["", "funding only"]).retrieve("Where is funding?"), [])
