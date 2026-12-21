import unittest

from replay import compare, observe


def trial(messages, *, success=False, critic="self", feedback=7, error=None):
    counters = {"prompt_tokens": 8, "completion_tokens": 3, "total_tokens": 11}
    if feedback:
        counters.update(feedback_prompt_tokens=feedback-1, feedback_completion_tokens=1, feedback_total_tokens=feedback)
    return observe({"finished": True, "success": success, "error": error, "token_counter": counters,
                    "history": [{"role": "user" if i % 2 == 0 else "assistant", "content": c}
                                for i, c in enumerate(messages)]}, critic)


class FeedbackTests(unittest.TestCase):
    def test_demonstration_is_never_the_feedback_and_unmetered_reviews_are_unknown(self):
        demo = "sample\nExpert feedback:\na teaching example"
        direct = trial([demo, "answer"], success=True, feedback=0)
        self.assertIsNone(direct.note)
        self.assertEqual(direct.reviewer_tokens, 0)
        reviewed = trial([demo, "draft", "Observation:\nYour answer is wrong.\n\nExpert feedback:\ncheck units\n",
                          "corrected"], success=True, feedback=0)
        self.assertEqual(reviewed.note, "check units\n")
        self.assertIsNone(reviewed.reviewer_tokens)
        self.assertTrue(reviewed.next_success and reviewed.wrong)

    def test_matching_requires_exact_observation_and_counts_an_eventual_recovery_separately(self):
        initial = ["same task", "first action"]
        observe_text = "Observation:\nitem is on the shelf\n"
        qa = trial(initial + [observe_text + "\nExpert feedback:\nreview A", "use tool"])
        qb = trial(initial + [observe_text + "\nExpert feedback:\nreview B", "inspect", "Observation:\nresult", "answer"],
                   success=True)
        bad = trial(initial + ["Observation:\nitem moved\n\nExpert feedback:\nreview B", "inspect"], success=True)
        other = trial(["different task prompt", *initial[1:], observe_text + "\nExpert feedback:\nreview B", "inspect"])
        r = compare({1: qa, 2: qa, 3: qa}, {1: qb, 2: bad, 3: other})
        self.assertEqual(r["matching_openings"], 2)
        self.assertEqual(r["with_both_notes"]["tasks"], 1)
        self.assertEqual(r["with_both_notes"]["rescues"], 1)
        self.assertEqual(r["next_success"]["reviewed"], 0)
        self.assertEqual(r["following_wrong_proposal"], {"tasks": 0})
