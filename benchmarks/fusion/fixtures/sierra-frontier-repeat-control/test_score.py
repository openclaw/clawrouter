import unittest

from score import load, task_scores


class TrialComparisonTests(unittest.TestCase):
    def test_same_model_never_draws_an_attempt_twice(self):
        scores = task_scores([{"opus": a, "gpt": 0} for a in [1, 0, 0, 0]])
        self.assertEqual(scores["opus"], 0.25)
        self.assertEqual(scores["opus_oracle"], 0.5)
        self.assertEqual(scores["mixed_oracle"], 0.25)

    def test_matched_trial_policy_sees_only_errors(self):
        scores = task_scores([{"opus": 1, "gpt": b} for b in [None, 0, 0, 0]])
        self.assertEqual(scores["gpt_attempts"], 1.25)
        self.assertEqual(scores["gpt_retry_peer"], 0.25)
        self.assertEqual(scores["gpt_retry_self"], 0)
        self.assertEqual(scores["opus_attempts"], 1)

    def test_mixed_alignment_changes_oracle(self):
        scores = task_scores([{"opus": v, "gpt": v} for v in [0, 0, 1, 1]])
        self.assertAlmostEqual(scores["mixed_oracle"], 5 / 6)
        self.assertEqual(scores["same_index_mixed_oracle"], 0.5)
        self.assertEqual(scores["independent_mixed_oracle"], 0.75)

    def test_published_matrix_preserves_missingness(self):
        tasks = load()
        self.assertEqual(sum(t["gpt"] is None for task in tasks for t in task), 41)
        self.assertEqual(sum(all(t["gpt"] is not None for t in task) for task in tasks), 75)


if __name__ == "__main__":
    unittest.main()
