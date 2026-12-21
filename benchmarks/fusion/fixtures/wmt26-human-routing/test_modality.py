import unittest

from modality import evaluate, fit_grouped, medium
from replay import MODELS


class ModalityTests(unittest.TestCase):
    def test_media_tags_preserve_text_routes_and_detect_mixed_inputs(self):
        self.assertEqual(medium("<p>figure.png &lt;img&gt;</p>"), "text")
        self.assertEqual(medium("<IMG src='report.png' />"), "image")
        self.assertEqual(medium("<video controls src='clip.mp4'></video>"), "audiovisual")
        self.assertEqual(medium("<picture><img /></picture><audio />"), "mixed")

    def test_small_groups_shrink_towards_direction_prior(self):
        row = dict(medium="text", answers={"a": {"score": 1}, "b": {"score": 100}})
        def fit(n):
            return fit_grouped([row] * n, ["a", "b"], lambda _: {"a": 90, "b": 80},
                               lambda r: r["medium"])["text"]
        self.assertEqual((fit(1), fit(4)), ("a", "b"))

    def test_unseen_groups_and_missing_candidate_ratings(self):
        def row(doc, direction, dev, models, preferred):
            return dict(doc=doc, direction=direction, medium="text", domain="news", dev=dev,
                        answers={m: dict(score=90 if m == preferred else 10, major=0) for m in models})
        rows = [row("train", "known", True, MODELS, MODELS[1]),
                row("test", "new", False, MODELS, MODELS[0]),
                row("fresh", "new", False, [MODELS[1]], MODELS[1]),
                row("missing", "new", False, [MODELS[0]], MODELS[0])]
        scores = evaluate(rows)
        self.assertEqual(scores["all"]["scores"]["both"]["quality"], 10)
        self.assertEqual(scores["partial_candidates"], 2)
        self.assertEqual(scores["new_documents"]["segments"], 1)
        self.assertEqual(scores["partial"]["scores"]["both"]["quality"], 90)


if __name__ == "__main__":
    unittest.main()
