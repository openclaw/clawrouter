import unittest

from split_editors import editor_means, evaluate, later_answers, opening_plan


class SplitEditorTests(unittest.TestCase):
    pair = ["m1", "m2"]
    priors = {"rank": pair, "global": {"m1": 80, "m2": 75}, "directions": {}}
    key = ("a-b", "doc")

    def test_independent_grade_excludes_opening_person_and_weights_editors_equally(self):
        opening = [("a", {"m1": (50, 1), "m2": (90, 0)}),
                   ("b", {"m1": (50, 1), "m2": (90, 0)})]
        pair, editors, chosen = opening_plan(self.priors, self.key, opening, True)
        self.assertEqual(chosen, "m2")
        self.assertIsNone(opening_plan(self.priors, self.key, opening, False))
        excluded = editors["m1"]
        self.assertEqual(excluded, editors["m2"])
        later = [(excluded, {"m1": (100, 0), "m2": (10, 2)}),
                 ("third", {"m1": (20, 2), "m2": (90, 0)}),
                 ("third", {"m1": (80, 0), "m2": (90, 0)}),
                 ("fourth", {"m1": (80, 1), "m2": (60, 1)})]
        grades = editor_means(later, True)
        self.assertEqual(later_answers(pair, editors, grades, True)["m1"], {"score": 65, "major": 1})
        report = evaluate({self.key: {0: opening, 1: later}}, {(*self.key, 0), (*self.key, 1)}, self.priors, True)
        self.assertEqual(report["independent"]["policies"]["reviewed"]["score"], 75)
        self.assertEqual(report["matched_same"]["policies"]["direction"]["score"], 100)
        only_opening_person = [(excluded, {"m1": (0, 0), "m2": (0, 0)})]
        no_coverage = evaluate({self.key: {0: opening, 1: only_opening_person}}, set(), self.priors, True)
        self.assertEqual(no_coverage["independent"]["segments"], 0)
        self.assertEqual(report["choices_sha256"], no_coverage["choices_sha256"])

    def test_joint_screen_is_distinct_from_separate_observations_by_one_editor(self):
        opening = [("a", {"m1": (50, 0)}), ("a", {"m2": (95, 0)})]
        self.assertIsNone(opening_plan(self.priors, self.key, opening, True))
        _, editors, chosen = opening_plan(self.priors, self.key, opening, False)
        self.assertEqual(chosen, "m2")
        self.assertEqual(editors, {"m1": "a", "m2": "a"})
        grades = editor_means([("b", {"m1": (60, 0)}), ("a", {"m2": (100, 0)})], False)
        self.assertIsNone(later_answers(self.pair, editors, grades, True))

    def test_hindsight_group_choice_cannot_switch_between_later_segments(self):
        opening = [("a", {"m1": (100, 0), "m2": (50, 0)})]
        later = {1: [("b", {"m1": (90, 0), "m2": (20, 0)})],
                 2: [("b", {"m1": (10, 0), "m2": (80, 0)})]}
        report = evaluate({self.key: {0: opening, **later}}, set(), self.priors, True)
        self.assertEqual(report["independent"]["hindsight_gain_over_direction"],
                         {"one_choice_per_group": 0, "one_choice_per_segment": 35})
