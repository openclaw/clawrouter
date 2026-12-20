import unittest

from replay import development_document
from submitted_workflows import average_reviewers, paired_screens, summarize


class SubmittedWorkflowTests(unittest.TestCase):
    def test_only_joint_screen_with_verified_text_qualifies(self):
        name = next(str(n) for n in range(20) if not development_document("books_###_" + str(n)))
        key = ("d", "books_###_" + name, 0)
        workflow, solo = "UvA-MT", "GPT 5.5"
        displayed = {(*key, m): m for m in (workflow, solo)}
        item = dict(item_id=name, tgt={workflow: workflow, solo: solo})
        def line(*grade_dicts):
            return dict(user_id="editor", item=[item] * len(grade_dicts), annotation=grade_dicts)
        official = dict(normalise_direction=str, split_item_id=lambda x: ("books", x, 0),
                        _finite_score=lambda s: s, count_spans=lambda grade, _: 0)
        policy = dict(defaultModel=solo, domains={})
        a, b = {workflow: {"score": 80}}, {solo: {"score": 60}}
        self.assertFalse(paired_screens(official, {"d": [line(a, b)]}, policy, displayed))
        pairs = paired_screens(official, {"d": [line({**a, **b})]}, policy, displayed)
        self.assertEqual(average_reviewers(pairs[workflow][key])[workflow]["score"], 80)
        with self.assertRaises(ValueError):
            paired_screens(official, {"d": [line({**a, **b})]}, policy, {**displayed, (*key, solo): "other"})

    def test_repeated_grades_get_one_vote_per_person(self):
        def review(n):
            return {"a": dict(score=n, major=1), "b": dict(score=80, major=0)}
        answers = average_reviewers({"e1": [review(100), review(80)], "e2": [review(60)]})
        self.assertEqual(answers["a"]["score"], 75)
        row = dict(direction="d", doc="source", choices=dict(workflow="a", solo="b"), answers=answers)
        report = summarize([row])
        self.assertEqual((report["worse"], report["gain"]), (1, -5))
        self.assertEqual(summarize([]), {"segments": 0})
