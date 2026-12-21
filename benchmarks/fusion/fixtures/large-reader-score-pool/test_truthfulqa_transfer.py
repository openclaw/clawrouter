import unittest

from hellaswag import MODELS, route_decisions
from replay import probabilities
from truthfulqa_transfer import validate_scores


class TruthfulQATransferTests(unittest.TestCase):
    def test_native_mc2_prefix_and_true_labels_can_differ(self):
        mc1 = {"choices": ["x", "yy"], "labels": [1, 0]}
        mc2 = {"choices": ["x", "z", "xx"], "labels": [1, 0, 1]}
        scores = [-1, -2, -2, -3, -1]
        probs = probabilities(scores[2:])
        raw, err = validate_scores(scores, mc1, mc2, True, probs[0])
        self.assertEqual(raw, scores[:2])
        self.assertAlmostEqual(err, probs[2])
        with self.assertRaisesRegex(ValueError, "MC1"):
            validate_scores(scores, mc1, mc2, False, probs[0])
        with self.assertRaisesRegex(ValueError, "MC2"):
            validate_scores(scores, mc1, mc2, True, probs[0] + probs[2])

    def test_conservative_ties_follow_the_used_reader(self):
        v = [-2, -2, -4]
        readers = {m: {"raw": v, "normalized": v} for m in MODELS}
        ans, tied, used = route_decisions({"readers": readers})
        self.assertTrue(used)
        self.assertEqual(ans["cascade"], 0)
        self.assertTrue(tied["weighted"])
        self.assertTrue(tied["gated_dbrx_pair"])
