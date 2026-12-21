import copy
import json
import unittest
from pathlib import Path

import whole_file as w


class WholeFileTest(unittest.TestCase):
    def test_delta_round_trip(self):
        left = "const a=1;\r\nconst b=2;"
        for right in (None, "", left, "// hi\n" + left, "const a=1;\n", "end\r\n"):
            self.assertEqual(w.materialize(left, w.changes(left, right)), right)
        with self.assertRaises(ValueError):
            w.materialize(left, [[1, 2, "x"], [0, 1, "y"]])

    def test_only_complete_assistant_output_qualifies(self):
        r = {
            "answer": "```js\nexport default 1;\n```",
            "message_role": "assistant",
            "stop": "stop",
            "projection": {"answer_only": True},
        }
        self.assertEqual(w.module_text(r), "export default 1;\n")
        self.assertIsNone(w.module_text({**r, "stop": "length"}))

    def test_final_arm_accounting(self):
        from unittest.mock import patch

        study = json.loads(
            (Path(__file__).parent / "whole-file-results.json").read_bytes()
        )
        ctxs = {task: {} for task in study["cases"]}
        with patch.object(w.run, "qualify", return_value=ctxs):
            damaged = copy.deepcopy(study)
            del damaged["cases"][next(iter(ctxs))]["direct-qwen"]
            with self.assertRaisesRegex(ValueError, "arm"):
                w.regrade(None, damaged)
