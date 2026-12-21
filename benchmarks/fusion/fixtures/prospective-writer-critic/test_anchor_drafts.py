import unittest
from unittest.mock import patch

import run
from anchor_drafts import contract, summarize


class AnchorTest(unittest.TestCase):
    def test_apply_uses_exact_source_indentation(self):
        original = "function f() {\n\treturn 0;\n}\n"
        data = {"original": original, "digest": run.sha(original.encode())}
        edit = {
            "path": "index.js",
            "startLine": 2,
            "search": "\treturn 0;",
            "replace": "\treturn 1;",
        }
        self.assertEqual(
            contract("apply", {**data, "patch": {"edits": [edit]}}),
            original.replace("0", "1"),
        )
        edit["search"] = "return 0;"
        self.assertIsNone(contract("apply", {**data, "patch": {"edits": [edit]}}))

    def test_applicable_noop_is_not_a_changed_artifact(self):
        metrics = {
            "public": {"executable": True, "passed": 1, "total": 2},
            "upstream": {"passed": 0, "total": 1, "complete": True},
        }
        with patch("anchor_drafts.score", return_value=metrics):
            same = summarize("example", "original", {"parent": "original"})
        self.assertTrue(same["applied"])
        self.assertFalse(same["changed"])
        self.assertFalse(same["solved"])
