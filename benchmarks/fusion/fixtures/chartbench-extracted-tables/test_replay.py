from decimal import Decimal
import unittest

from replay import binary, grade, number, numeric_correct, validate, vote


class ChartEvidenceTest(unittest.TestCase):
    def test_explicit_answers_and_question_level_tiebreak(self):
        self.assertIsNone(binary("Yesterday's chart"))
        self.assertIsNone(binary("I cannot tell"))
        self.assertEqual(binary("  YES, indeed"), "yes")
        self.assertEqual(vote("yes", "no", "no"), "no")
        self.assertEqual(vote("yes", "no", None), "yes")
        self.assertEqual(vote(None, "no", "yes"), "no")

    def test_numeric_grade_requires_a_literal_and_preserves_units(self):
        self.assertIsNone(number("approximately 10 units"))
        self.assertEqual(number("1,234.5."), (Decimal("1234.5"), False))
        self.assertTrue(numeric_correct(number("0.25"), number("25%")))
        self.assertFalse(numeric_correct(number("0.25%"), number("25%")))
        self.assertFalse(numeric_correct(number("-1"), number("0")))
        self.assertTrue(numeric_correct(number("105"), number("100")))
        self.assertFalse(numeric_correct(number("105.01"), number("100")))

    def test_duplicate_release_occurrences_and_exact_prompt_join(self):
        q = dict(id=7, image="chart.png", type={"QA": "Acc+", "task": "CR", "chart": "line"},
                 conversation=[dict(query="a", label="Yes"), dict(query="b", label="No")])
        def arm(prefix, answer):
            return {**q, "conversation": [dict(query=prefix + f"Question: {t['query']} Please answer yes or no. Answer:",
                                                label=t["label"], answer=answer) for t in q["conversation"]]}
        raw = arm("", "Yes")
        assisted = arm("The key information in the chart has been extracted as below:\nx|1\n", "No")
        archive = [[q], [raw], [assisted], [raw, arm("", "No")], [raw]]
        rows = validate(archive)
        self.assertEqual(rows[0]["table"], "x|1")
        self.assertEqual(rows[0]["answers"]["gpt"], ["Yes", "No"])
        scores = grade(rows)
        self.assertEqual(scores["arms"]["gpt"]["both_correct"], 0)
        self.assertEqual(scores["calls"]["panel_deplot"]["small_tiebreaks"], 0)
        with self.assertRaises(ValueError):
            validate([*archive[:2], [arm("wrong table\n", "No")], *archive[3:]])
        with self.assertRaises(ValueError):
            validate([*archive[:-1], [raw, raw]])


if __name__ == "__main__":
    unittest.main()
