import json
import math
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from local_labels import (
    Case,
    combine,
    key,
    observed,
    packed_observations,
    project,
    read_observations,
    requests_for,
    score,
    stage,
)


def response(token='B"}'):
    return {
        "done_reason": "stop",
        "message": {"role": "assistant", "content": '{"answer":"' + token},
        "logprobs": [
            {"bytes": list(b'{"answer":"')},
            {
                "bytes": list(token.encode()),
                "logprob": -0.04,
                "top_logprobs": [
                    {
                        "bytes": list((c + token[1:]).encode()),
                        "logprob": -0.04 if c == "B" else -6.0,
                    }
                    for c in "ABCD"
                ],
            },
        ],
    }


class LocalLabelTests(unittest.TestCase):
    def test_byte_aligned_alternatives_with_shared_json_suffix(self):
        data = response()
        result = project(data)
        self.assertEqual(result["kind"], "full")
        self.assertEqual(
            observed({"message_role": "assistant", "projection": result}, (2, 0, 1, 3))[
                0
            ],
            0,
        )
        # An alternative with different suffix bytes is not the same decision.
        data["logprobs"][1]["top_logprobs"][0]["bytes"] = list(b"A")
        self.assertEqual(project(data), {"kind": "incomplete", "answer": "B"})

    def test_repeated_key_truncation_and_inconsistent_native_scores(self):
        data = response()
        data["message"]["content"] = '{"answer":"A","answer":"B"}'
        self.assertEqual(project(data)["kind"], "invalid")
        data = response()
        data["done_reason"] = "length"
        self.assertEqual(project(data)["kind"], "invalid")
        data = response()
        data["logprobs"][1]["logprob"] = -0.5
        self.assertEqual(project(data)["kind"], "incomplete")
        data = response()
        data["logprobs"][1]["top_logprobs"][1]["logprob"] = math.nan
        self.assertEqual(project(data)["kind"], "incomplete")

    def test_rejects_nonassistant_or_tool_responses(self):
        for field, value in (
            ("role", "user"),
            ("tool_calls", [{}]),
            ("function_call", {"name": "f"}),
        ):
            data = response()
            data["message"][field] = value
            self.assertEqual(project(data)["kind"], "invalid")
        self.assertEqual(
            observed(
                {"message_role": "user", "projection": project(response())},
                (0, 1, 2, 3),
            ),
            (None, None),
        )

    def test_projection_fallback_tie_and_option_alignment(self):
        # Canonical option 3 is presented as B, then as C in the reversed menu.
        order = (2, 3, 0, 1)
        table = {"kind": "full", "answer": "B", "scores": [-4, -0.01, -4, -4]}
        a = observed({"message_role": "assistant", "projection": table}, order)
        reverse = {**table, "answer": "C", "scores": table["scores"][::-1]}
        b = observed({"message_role": "assistant", "projection": reverse}, order[::-1])
        self.assertEqual(combine(a, b, order), (3, False))
        self.assertEqual(combine((1, None), b, order), (1, False))
        self.assertEqual(combine((None, None), b, order), (3, False))
        tie = (0, dict.fromkeys(order, 0.25))
        self.assertEqual(combine(tie, tie, order), (2, True))

    def test_identical_observations_reproduce_budget_and_direct_controls(self):
        c = Case("id", "subject", "question?", ("w", "x", "y", "z"), 0, (1, 0, 2, 3), 0)
        requests = requests_for([c])
        self.assertEqual(len(requests), 4)
        rows = {}
        for model in ("llama", "qwen"):
            for reverse in (0, 1):
                req, order = stage(c, model, reverse)
                answer = (
                    "ABCD"[order.index(c.gold)]
                    if model == "qwen"
                    else "ABCD"[order.index(1)]
                )
                rows[key(req)] = {
                    "message_role": "assistant",
                    "projection": {"kind": "incomplete", "answer": answer},
                    "prompt_tokens": 12,
                    "output_tokens": 4,
                }
        result = score([c], rows)
        self.assertEqual(result["correct"]["mixed"], 0)
        self.assertEqual(result["correct"]["qwen_repeat"], 1)
        self.assertEqual(result["only_qwen_correct"], 1)
        self.assertEqual(result["charges"]["mixed"]["reads"], 2)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "labels"
            data = packed_observations(rows)
            path.write_bytes(data)
            self.assertEqual(
                packed_observations(read_observations(path, requests)), data
            )
            line = data.splitlines()[0]
            path.write_bytes(data + line)
            with self.assertRaises(ValueError):
                read_observations(path, requests)
            self.assertNotIn("messages", json.loads(line))
