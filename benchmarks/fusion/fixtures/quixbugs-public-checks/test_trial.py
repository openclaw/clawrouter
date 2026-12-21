import json
import subprocess
import unittest

from corpus import HERE, encode
from report import outcomes
from trial import request, source, validate


class TransferTest(unittest.TestCase):
    def test_python_fence_and_truncation(self):
        r = {
            "stop": "stop",
            "projection": {"deliverable": True},
            "answer": "```python\ndef f(): return 1\n```",
        }
        self.assertEqual(source(r), "def f(): return 1\n")
        self.assertIsNone(source({**r, "stop": "length"}))
        self.assertIsNone(source({**r, "projection": {"deliverable": False}}))

    def test_crossed_editor_receives_only_supplied_feedback(self):
        context = {
            "submission": "draft",
            "public_checks": [{"args": [1], "expected": 2, "actual": {"value": 1}}],
        }
        a = request("lis", "parent", "a", repeat=True, feedback=context)
        b = request("lis", "parent", "b", repeat=True, feedback=context)
        self.assertEqual(a["messages"], b["messages"])
        self.assertEqual(a["options"], b["options"])
        self.assertTrue(a["messages"][0]["content"].endswith(encode(context)))
        with self.assertRaises(ValueError):
            validate({"models": {}, "rows": {}}, {})

    def test_groups_and_types(self):
        ctx = {
            "expected": [{"value": False}, {"value": 1}, {"value": None}],
            "public": [0],
            "upstream": 2,
        }
        row = outcomes(ctx, [{"value": 0}, {"value": 1}, {"error": True}])
        self.assertFalse(row["output_solved"])
        self.assertEqual(
            (
                row["upstream_passed"],
                row["held_upstream_passed"],
                row["transfer_passed"],
            ),
            (1, 1, 0),
        )

    def test_live_selector_skips_and_retains_by_id(self):
        sets = {
            "parent": [True, False],
            "first/llama": [False, True],
            "first/qwen": [True, True],
            "second/qwen": [True, True],
            "second/llama": [True, False],
            "feedback/llama/llama": [True, False],
            "feedback/llama/qwen": [True, True],
        }
        data = {
            k: {"available": True, "checks": dict(zip(("x", "y"), v, strict=True))}
            for k, v in sets.items()
        }
        output = subprocess.run(
            ["node", str(HERE / "select.mjs")],
            input=encode(data),
            text=True,
            capture_output=True,
            check=True,
        )
        rows = json.loads(output.stdout)
        self.assertEqual(rows["llama"]["selected"], "parent")
        self.assertEqual(rows["llama/feedback/qwen"]["selected"], "feedback/llama/qwen")
        self.assertEqual(rows["qwen/feedback/llama"]["calls"], ["first/qwen"])
