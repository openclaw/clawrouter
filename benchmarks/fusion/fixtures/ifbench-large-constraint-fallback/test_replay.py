import unittest

from build import grade
from checks import checks
from score import compare, load, report


class ReplayTests(unittest.TestCase):
    def test_word_limits_and_multiple_rules(self):
        p = "The response must contain between 2 and 3 words. Use at least 2 unique words in the response."
        self.assertEqual(checks(p, "I’m here."), {"word_range": True, "unique_words": True})
        self.assertEqual(checks(p, "one-one"), {"word_range": True, "unique_words": False})

    def test_empty_and_unsupported(self):
        self.assertEqual(checks("Give me a title.", ""), {})
        self.assertEqual(checks("Write each word on a new line.", ""), {"newlines": False})

    def test_options_and_nesting(self):
        p = "Answer with one of the following options: I know or I don't know."
        self.assertTrue(checks(p, " I don't know ")["options"])
        self.assertFalse(checks(p, "I know why")["options"])
        p = "Nest parentheses (and [brackets {and braces}]) at least 3 levels deep."
        self.assertTrue(checks(p, "([{x}])")["nest"])
        self.assertFalse(checks(p, "([{x)]}")["nest"])

    def test_each_bullet_gets_a_child(self):
        p = "Your response must include bullet points denoted by * and at least one sub-bullet point denoted by - for each bullet point."
        self.assertTrue(checks(p, "* row\n  - child")["bullets"])
        self.assertFalse(checks(p, "* row\n* other\n  - child")["bullets"])

    def test_inconsistent_grades_fail(self):
        row = dict(instruction_id_list=["x"], follow_instruction_list=[False], follow_all_instructions=True)
        with self.assertRaises(ValueError):
            grade(row, ["x"])

    def test_policy_keeps_first_when_both_fail_and_counts_the_call(self):
        rows = [{"a_accept": 0, "b_accept": 0, "a_strict": 0, "b_strict": 1},
                {"a_accept": 1, "b_accept": 1, "a_strict": 1, "b_strict": 0}]
        result = compare(rows, "a", "b", "strict")
        self.assertEqual((result["selected"], result["calls"], result["switches"]), (1, 3, 0))
        self.assertEqual(result["same_calls_unchecked"], 2)

    def test_material_missingness_control(self):
        results = report(load())
        self.assertEqual(results["blank_counts"], {"gemini": 124, "qwen": 1, "oss": 58})
        r = results["nonblank_diagnostics"]["gemini_qwen"]["strict"]
        self.assertEqual((r["empty_only"]["selected"], r["both_nonblank"]["rescues"]), (138, 3))


if __name__ == "__main__":
    unittest.main()
