import unittest

from prefix_choice import route
from replay import MODELS
from reviewed_prefix import evaluate


class PrefixTests(unittest.TestCase):
    def test_opening_selects_once_and_is_excluded_from_all_quality_scores(self):
        def row(doc, index, scores, dev=False):
            return dict(doc=doc, direction="en-de", segment=index, dev=dev,
                        answers={m: {"score": n, "major": int(n < 50), "assessments": 2} for m, n in zip(MODELS, scores)})
        rows = [row("train", 0, [80, 79, 60, 55], True), row("first", 0, [10, 90, 0, 0]),
                row("first", 1, [40, 80, 0, 0]), row("second", 0, [90, 5, 0, 0]),
                row("second", 1, [50, 85, 0, 0]), row("no-opening", 1, [0]*4)]
        result = evaluate(rows)
        p = result["policies"]
        self.assertEqual((result["suffix_segments"], result["groups"]), (2, 2))
        self.assertEqual(p["direction"]["score"], 45)
        self.assertEqual(p["two_reviews"]["score"], 65)
        self.assertEqual(p["rotated_reviews"]["score"], 62.5)
        self.assertEqual(p["two_reviews"]["candidate_segments"], 6)
        self.assertEqual(p["two_reviews"]["opening_score_inputs"], 4)
        self.assertEqual(p["two_reviews"]["archived_assessments"], 8)
        original = result["decisions_sha256"]
        rows[2] = row("first", 1, [99, 2, 4, 8])
        self.assertEqual(evaluate(rows)["decisions_sha256"], original)

    def test_singleton_uses_direction_for_rotated_review(self):
        a = {m: {"score": i, "major": 0} for i, m in enumerate(MODELS)}
        rows = [dict(doc=doc, direction="en-x", segment=n, dev=dev, answers=a)
                for doc, n, dev in [("train", 0, True), ("test", 0, False), ("test", 1, False)]]
        self.assertEqual(evaluate(rows)["singleton_groups"], 1)
        with self.assertRaisesRegex(ValueError, "repeated segment"):
            evaluate(rows + rows[-1:])


    def test_caller_only_accepts_both_requested_scores(self):
        priors = {"global": dict(zip(MODELS, [80, 79, 58, 41])), "directions": {}, "rank": MODELS}
        self.assertEqual(route(priors, "unknown")["review"], list(MODELS[:2]))
        self.assertEqual(route(priors, "unknown", {MODELS[0]: 50, MODELS[1]: 75}), {"model": MODELS[1]})
        for invalid in [{}, {MODELS[0]: 0, MODELS[1]: True}, {MODELS[0]: 101, MODELS[1]: 0}]:
            with self.assertRaises(ValueError):
                route(priors, "unknown", invalid)

    def test_independent_editor_excludes_every_editor_of_either_opening(self):
        from reviewer_overlap import independent_suffix
        first, second = MODELS[:2]
        answers = {first: {"score": 80, "major": 0}, second: {"score": 35, "major": .5}}
        suffix = [dict(doc="d_###_x", direction="a", segment=1, answers=answers,
                       choices={"two_reviews": second, "direction": first})]
        def screen(editor, idx, values):
            systems = dict(zip((first, second), values))
            return {"user_id": editor, "item": [{"item_id": str(idx), "tgt": {k: "text" for k in systems}}],
                    "annotation": [{m: {"score": s} for m, s in systems.items()}]}
        data = {"a": [screen("opening", 0, [85, 90]), screen("opening", 1, [90, 10]),
                      screen("independent", 1, [70, 60])]}
        fns = {"normalise_direction": str, "split_item_id": lambda idx: ("d", "x", int(idx)),
               "_finite_score": float, "count_spans": lambda r, _: int(r["score"] < 50)}
        result = independent_suffix(suffix, {"a": (first, second)}, fns, data)
        self.assertEqual(result["independent"]["two_reviews"]["score"], 60)
        self.assertEqual(result["independent"]["direction"]["score"], 70)
        self.assertEqual(result["original"]["two_reviews"]["score"], 35)
