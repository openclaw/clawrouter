import json
import unittest

from arithmetic import integer_result
from run_local import run

CONTEXT = {"title": "League", "question": "How many Blue clubs?",
           "table": [["Club"], ["Blue"], ["Green"], ["Blue"]]}


def stopped(model, rows):
    return {"model": model, "done": True, "done_reason": "stop",
            "message": {"role": "assistant", "content": json.dumps({"op": "count_rows", "rows": rows})},
            "prompt_eval_count": 124, "eval_count": 15}


class LocalTest(unittest.TestCase):
    def test_default_executes_whole_number_expressions(self):
        def invoke(body):
            content = "2.4 / 1.2" if body["model"] == "first" else "1+1"
            self.assertEqual(body["options"]["num_predict"], 192)
            return {**stopped(body["model"], []),
                    "message": {"role": "assistant", "content": json.dumps({"expression": content})}}

        result = run(CONTEXT, "first", "peer", invoke=invoke)
        self.assertEqual(result["decision"], {"status": "accepted", "answer": 2})
        self.assertNotIn("evidence", result)
        for bad in ("3/2", "1/0", "3**3", "3//2", "1e6", "abs(-8)", "9" * 60):
            self.assertIsNone(integer_result(bad))

    def test_independent_same_model_calls_bind_the_original_inputs(self):
        requests = []

        def invoke(body):
            requests.append(body)
            return stopped(body["model"], [1, 3] if len(requests) == 1 else [3, 1])

        result = run(CONTEXT, "qwen:large", "qwen:large", "evidence", invoke, shape="tagged")
        self.assertEqual(result["decision"], {"status": "accepted", "answer": 2})
        self.assertEqual(result["evidence"]["rows"], [1, 3])
        self.assertEqual(result["evidence"]["op"], "count_rows")
        self.assertNotIn("column", result["evidence"])
        self.assertEqual(len(result["calls"]), 2)
        self.assertEqual(requests[0]["messages"], requests[1]["messages"])
        self.assertEqual([r["options"]["seed"] for r in requests], [41, 137])
        self.assertEqual(result["calls"][1]["output_tokens"], 15)

    def test_unusable_first_response_skips_peer(self):
        valid = stopped("model:one", [])
        for bad in [{**valid, "model": "model:other"}, {**valid, "done_reason": "length"},
                    {**valid, "done": 1}, {**valid, "message": {"role": "user", "content": "{}"}},
                    {**valid, "message": {"role": "assistant", "content": 'not JSON'}},
                    {**valid, "message": {"role": "assistant",
                                          "content": '{"op":"count_rows","rows":[],"column":0}'}}]:
            calls = []

            def invoke(body):
                calls.append(body)
                return bad

            result = run(CONTEXT, "model:one", "model:two", "value", invoke, shape="tagged")
            self.assertEqual(len(calls), 1)
            self.assertEqual(result["decision"]["status"], "abstained")

    def test_unusable_second_response_abstains(self):
        responses = iter([stopped("first", []), stopped("unexpected", [])])
        result = run(CONTEXT, "first", "peer", "value", lambda _: next(responses), shape="tagged")
        self.assertEqual(len(result["calls"]), 2)
        self.assertIsNone(result["decision"]["answer"])

    def test_oversized_context_refused_before_inference(self):
        for context in [{**CONTEXT, "table": [["A"]] * 38}, {**CONTEXT, "question": "oversize" * 1800}]:
            with self.assertRaises(ValueError):
                run(context, "first", "peer", "value", lambda _: self.fail("unexpected inference"))

    def test_identical_fixed_seed_requests_rejected_before_inference(self):
        with self.assertRaisesRegex(ValueError, "distinct seeds"):
            run(CONTEXT, "model", "model", invoke=lambda _: self.fail("unexpected inference"), seeds=(41, 41))


if __name__ == "__main__":
    unittest.main()
