import json
import unittest


class ChallengerConfirmationTests(unittest.TestCase):
    def test_promote_only_after_two_mapped_ballots(self):
        from rank import confirm_challenger

        case = {
            "question": "Pick a color.",
            "options": ["red", "green", "blue", "gray"],
            "suggestions": ["B", "A"],
        }

        def run(rankings):
            bodies = []

            def send(body):
                bodies.append(body)
                v = rankings[len(bodies) - 1]
                return {
                    "model": body["model"],
                    "done": True,
                    "done_reason": "stop",
                    "message": {
                        "role": "assistant",
                        "content": json.dumps({"fact": "colors", "ranking": v}),
                    },
                    "prompt_eval_count": 10,
                    "eval_count": 2,
                }

            result = confirm_challenger(case, send=send)
            self.assertEqual(len(bodies), len(result["calls"]))
            return result["answer"], bodies

        promoted, calls = run(["ABCD", "DCBA"])
        self.assertEqual(promoted, "A")
        self.assertEqual(len(calls), 2)
        self.assertNotIn("suggestions", str(calls))
        for rankings, expected_count in (
            (["BACD"], 1),
            (["bad"], 1),
            (["ABCD", "CBAD"], 2),
            (["ABCD", "bad"], 2),
        ):
            answer, used = run(rankings)
            self.assertEqual((answer, len(used)), ("B", expected_count))

    def test_positional_options_skip_calls_but_named_variables_do_not(self):
        from rank import confirm_challenger

        c = {
            "question": "Assets A and B differ. Which asset rises?",
            "options": ["blue", "red", "yellow", "all of the above"],
            "suggestions": ["C", "B"],
        }

        def forbidden(_):
            self.fail("position-dependent choices must not be reordered")

        self.assertEqual(
            confirm_challenger(c, send=forbidden),
            {"answer": "C", "calls": [], "position_dependent": True},
        )
        c["options"][-1] = "gray"

        def send(body):
            return {
                "model": body["model"],
                "done": False,
                "prompt_eval_count": 4,
                "eval_count": 1,
            }

        self.assertEqual(len(confirm_challenger(c, send=send)["calls"]), 1)

    def test_unused_second_reading_rejected_before_live_dispatch(self):
        from confirmation_transfer import verify_resume

        row = {
            "question": "Choose a name.",
            "options": ["red", "blue", "pink", "white"],
            "answers": {"claude": "A", "gpt": "B"},
        }

        class Unused:
            def __init__(self):
                self.done = {"extra": {}}

            def ask(self, _):
                raise AssertionError("validation must not dispatch")

        with self.assertRaisesRegex(ValueError, "unused or foreign"):
            verify_resume([row], Unused())

    def test_population_counts_shared_mistakes_and_conditional_usage(self):
        from confirmation_transfer import evaluate, key

        class Journal:
            def __init__(self):
                self.done = {}

            def ask(self, req):
                h = key(req)
                if h not in self.done:
                    ranking = ("ABCD", "DCBA")[len(self.done)]
                    self.done[h] = {
                        "answer": json.dumps({"fact": "colors", "ranking": ranking}),
                        "message_role": "assistant",
                        "model": req["model"],
                        "stop": "stop",
                        "prompt_tokens": 10,
                        "output_tokens": 4,
                        "elapsed_ns": 1,
                    }
                return self.done[h]

        row = {
            "question": "Pick a color.",
            "options": ["red", "blue", "green", "gray"],
            "gold": ["A"],
            "subject": "management",
            "answers": {"claude": "B", "gpt": "A", "llama": "A", "small": "B"},
        }
        shared = {
            **row,
            "question": "Second problem.",
            "answers": {"claude": "D", "gpt": "D", "llama": None, "small": None},
        }
        journal = Journal()
        result = evaluate([row, shared], journal)
        self.assertEqual(result["judge_usage"], {"calls": 2, "tokens": 28})
        self.assertEqual(result["scores"]["population"]["shared_wrong"], 1)
        self.assertEqual(result["scores"]["disagreements"]["rescued"], 1)
        self.assertEqual(result["eight_b_gate"]["gpt_calls"], 1)
        self.assertEqual(result["eight_b_gate"]["judge_calls"], 0)
        self.assertEqual(result["eight_b_gate"]["lost_vs_ungated"], 1)
        self.assertEqual(result, evaluate([row, shared], journal))

    def test_neither_nor_and_function_arguments(self):
        from rank import confirm_challenger

        c = {
            "question": "Pick an expression.",
            "options": ["f(a)", "f(b)", "f(c)", "f(d)"],
            "suggestions": ["B", "C"],
        }

        def send(body):
            return {"model": body["model"], "done": False}

        self.assertEqual(len(confirm_challenger(c, send=send)["calls"]), 1)
        c["options"][-1] = "The b and d coefficients are significant"
        self.assertEqual(len(confirm_challenger(c, send=send)["calls"]), 1)
        c["options"][-1] = "Neither A nor B"
        self.assertTrue(confirm_challenger(c, send=send)["position_dependent"])

    def test_ordinal_groups_and_explicit_caller_flag_defer_to_incumbent(self):
        from rank import confirm_challenger

        c = {
            "question": "Pick.",
            "options": ["red", "gray", "blue", "Both of the first two choices"],
            "suggestions": ["C", "B"],
        }

        def forbidden(_):
            self.fail("the caller's incumbent must be retained before dispatch")

        self.assertEqual(confirm_challenger(c, send=forbidden)["calls"], [])
        c["options"][-1] = "green"
        self.assertEqual(
            confirm_challenger({**c, "position_dependent": True}, send=forbidden)[
                "calls"
            ],
            [],
        )
        with self.assertRaises(ValueError):
            confirm_challenger({**c, "position_dependent": "yes"}, send=forbidden)

    def test_receipt_replay_preserves_nonassistant_roles(self):
        from confirmation_transfer import response
        from rank import MODEL, confirm_challenger

        c = {
            "question": "Pick a color.",
            "options": ["red", "blue", "green", "gray"],
            "suggestions": ["B", "A"],
        }
        receipt = {
            "model": MODEL,
            "stop": "stop",
            "answer": json.dumps({"fact": "test", "ranking": "ABCD"}),
            "message_role": "user",
            "prompt_tokens": 10,
            "output_tokens": 4,
        }
        result = confirm_challenger(c, send=lambda _: response(receipt))
        self.assertEqual(result["answer"], "B")
        self.assertIsNone(result["calls"][0]["ranking"])
