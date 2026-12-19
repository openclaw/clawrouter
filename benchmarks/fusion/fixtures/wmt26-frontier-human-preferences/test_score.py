import unittest

from build import grades, preference
from score import summarize


def case(key, grades_, votes, family="one"):
    return {"id": key, "grades": grades_, "votes": votes, "family": family, "lang": "x", "screens": 1, "equal": False}


class Checks(unittest.TestCase):
    def test_reference_free_votes_handle_ties_and_missing_scores(self):
        for scores, expected in [({"a": 0, "b": 1}, 1), ({"a": 8, "b": 4}, -1), ({"a": 3, "b": 3}, 0),
                                 ({"a": float("nan"), "b": 1}, None), ({"a": 4}, None)]:
            self.assertEqual(preference(scores, "a", "b"), expected)

    def test_human_scores_require_the_same_screen(self):
        def record(k, scores):
            return {"screen_id": k, "annotator_id": "anon", "task2_pred": scores}
        s1, s2 = record(1, {"a": 40}), record(2, {"b": 100})
        self.assertEqual(grades([{"screens": [s1, s2]}], "a", "b"), (None, 0))
        s3 = record(3, {"a": 40, "b": 90})
        self.assertEqual(grades([{"screens": [s1, s2, s3]}], "a", "b"), ([40, 90], 1))
        with self.assertRaises(ValueError):
            grades([{"screens": [s3, s3]}], "a", "b")

    def test_unanimity_preserves_the_strong_anchor_on_missing_tied_or_split_votes(self):
        rows = [case("a", [80, 60], {"comet": -1, "sol": -1}),
                case("b", [60, 80], {"comet": 0, "sol": -1}),
                case("c", [60, 80], {"comet": -1, "sol": None}),
                case("d", [60, 80], {"comet": -1, "sol": 1})]
        s = summarize(rows)
        self.assertEqual(s["fixed"], [65, 75])
        self.assertEqual(s["unanimous"]["mean"], 80)
        self.assertEqual(s["unanimous"]["switches"], 1)
        self.assertEqual(s["unanimous"]["both_scored"], 3)
        self.assertIsNone(s["unanimous"]["family_bootstrap_interval_vs_anchor"])
        self.assertEqual(s["judges"]["sol_first"]["both_scored"], 3)
        self.assertEqual(s["judges"]["comet_peer"]["mean"], 70)

    def test_identical_text_switch_gets_an_anchor_grade_sensitivity(self):
        item = case("a", [75, 60], {"comet": 1, "sol": 1})
        item["equal"] = True
        rule = summarize([item])["judges"]["sol_first"]
        self.assertEqual((rule["switches"], rule["text_changes"]), (1, 0))
        self.assertEqual((rule["mean"], rule["mean_keeping_anchor_grade_on_equal_text"]), (60, 75))

    def test_fixed_comparison_cannot_double_count_an_item(self):
        row = case("a", [75, 90], {})
        self.assertEqual(summarize([row])["external"]["delta_vs_fixed"], [0, -15])
        with self.assertRaises(ValueError):
            summarize([row, row])


if __name__ == "__main__":
    unittest.main()
