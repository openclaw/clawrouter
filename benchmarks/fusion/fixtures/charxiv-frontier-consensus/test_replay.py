import copy
import unittest

from replay import MODELS, decide, evaluate, join, key


class ConsensusTests(unittest.TestCase):
    def test_raw_answer_keys_preserve_units_and_coordinates(self):
        self.assertEqual(key("There are 2 lines in the plot."), key("2.0"))
        self.assertEqual(key("Yes, the lines intersect."), key("yes"))
        self.assertNotEqual(key("2%"), key("2"))
        self.assertNotEqual(key("At row 2, the answer is 6."), key("6"))
        self.assertNotEqual(key("0.1 ms"), key("0.1 s"))
        self.assertNotEqual(key("N/A"), key(" "))
        self.assertNotEqual(key("There are 2 lines.", strict=True), key("2", strict=True))

    def test_switch_requires_a_visible_answer_and_preserves_the_gpt_response(self):
        self.assertEqual(decide({"claude": "3", "gpt": ""}), (False, False))
        self.assertEqual(decide({"claude": "2", "gpt": "2.0"}), (False, False))
        self.assertEqual(decide({"claude": "3", "gpt": "2", "gemini": "2.0"}), (True, True))
        raw = {"claude": "3", "gpt": "2", "gemini": "2"}
        scores = {"claude": 0, "gpt": 1, "gemini": 0}
        report = evaluate([(10, 1, raw, scores)])
        self.assertEqual((report["correct"], report["alternate_peer_correct"]), (1, 0))
        self.assertEqual(report["literal_peer_grade_conflicts_on_switch"], 1)
        self.assertEqual(report["calls"], {m: 1 for m in MODELS})

    def test_join_checks_identity_separately_from_score_eligibility(self):
        question = {"7": {"figure_id": 7, "query": "Which line?", "inst_category": 3}}
        gen = {m: {"7": {"figure_id": 7, "raw_question": "Which line?", "inst_category": 3, "response": "x"}} for m in MODELS}
        grade = {m: {"7": {"figure_id": "7", "score": 1, "extracted_answer": "grader only"}} for m in MODELS}
        rows, counts = join("reasoning", question, gen, grade)
        self.assertEqual((len(rows), counts), (1, {"missing": 0, "invalid_scores": 0}))
        self.assertTrue(all(answer == "x" for answer in rows[0][2].values()))
        bad = copy.deepcopy(gen)
        bad["gpt"]["7"]["raw_question"] = "Another question?"
        with self.assertRaisesRegex(ValueError, "mismatched"):
            join("reasoning", question, bad, grade)
        grade["gpt"]["7"]["score"] = -1
        self.assertEqual(join("reasoning", question, gen, grade)[1]["invalid_scores"], 1)
        del grade["gpt"]["7"]
        self.assertEqual(join("reasoning", question, gen, grade)[1]["missing"], 1)


if __name__ == "__main__":
    unittest.main()
