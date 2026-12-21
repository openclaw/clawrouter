import unittest

from parser_feedback import (
    check_usage,
    diagnostic,
    paired_assertions,
    prompt,
    receipt_usage,
)
from study import revise_message


class ParserFeedbackTest(unittest.TestCase):
    def test_applied_line_maps_back_after_two_edits(self):
        parent = "const a = 1;\nconst b = 2;\nconsole.log(a + b);\n"
        patch = {
            "edits": [
                {"first": 1, "last": 1, "replacement": "// comment\nconst a = 1;"},
                {"first": 3, "last": 3, "replacement": "console.log(a + );"},
            ]
        }
        for kind in ("module", "commonjs"):
            with self.subTest(kind=kind):
                r = diagnostic(parent, patch, kind)
                self.assertEqual(r["applied_line"], 4)
                self.assertEqual(
                    [v["origin"] for v in r["excerpt"]], ["edit 1-1", "2", "edit 3-3"]
                )
                self.assertTrue(r["message"])

    def test_parse_success_and_unapplied_patch_stay_ineligible(self):
        self.assertIsNone(diagnostic("export default 1;", {"edits": []}, "module"))
        self.assertIsNone(diagnostic("export default 1;", None, "module"))

    def test_same_family_receipt_cannot_move_between_drafts(self):
        receipt = {
            "model": "root",
            "stop": "stop",
            "prompt_tokens": 1,
            "output_tokens": 1,
            "elapsed_ns": 2,
        }
        usage = receipt_usage(receipt, "first", "edit")
        self.assertEqual(usage["native_ns"], {})
        check_usage(usage, "root", "first", "edit")
        for draft, edit in [("other", "edit"), ("first", "other")]:
            with self.assertRaises(ValueError):
                check_usage(usage, "root", draft, edit)

    def test_paired_assertions_keep_gain_and_loss_at_equal_total(self):
        c = {
            "hidden": {
                "inputs": [[0], [1]],
                "format": "esm",
                "expected": [{"value": 0}, {"value": 1}],
            }
        }
        changes = paired_assertions("export default x=>0", "export default x=>1", c)
        self.assertEqual(changes, {"hidden": {"gained": [1], "lost": [0]}})

    def test_public_only_message_is_exact_prefix(self):
        public = {"executable": False, "passed": 0, "total": 3, "first_failure": None}
        self.assertTrue(
            prompt(public, {"message": "test"})["content"].startswith(
                revise_message(public, None)["content"] + "\n"
            )
        )
