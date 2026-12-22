"""Regression cases for edit application and the checked migration caller."""

import hashlib
import unittest
from unittest.mock import patch

from compiler_edit import apply_edits, replacements
from migrate import build_pool, migrate


class EditChecks(unittest.TestCase):
    def test_duplicate_keys_are_rejected_instead_of_changing_the_patch(self):
        response = {
            "stop": "stop",
            "message_role": "assistant",
            "answer": '{"edits":[{"old":"wrong","old":"1","new":"0","count":1}]}',
        }
        self.assertIsNone(replacements(response))
        response["answer"] = '{"edits":[],"edits":[{"old":"1","new":"0","count":1}]}'
        self.assertIsNone(replacements(response))

    def test_count_must_match_and_result_must_parse(self):
        src = "def emit(n): return 'old'"
        self.assertIsNone(apply_edits(src, [{"old": "old", "new": "new", "count": 2}]))
        self.assertIsNone(apply_edits(src, [{"old": "'old'", "new": "?", "count": 1}]))
        self.assertEqual(
            apply_edits(src, [{"old": "old", "new": "new", "count": 1}]),
            "def emit(n): return 'new'",
        )

    def test_only_authenticated_accepted_edits_enter_pool(self):
        source = "def emit(n): return '.x'"
        digest = lambda s: hashlib.sha256(s.encode()).hexdigest()
        base = {"source": source, "sourceSha256": digest(source), "request": "parent"}
        library = {"qwen": base, "repeat": base, "recovered": base}
        replacement = {"old": ".x", "new": ".y", "count": 1}
        accepted = {
            "accepted": True,
            "sourceSha256": digest(source.replace(".x", ".y")),
            "replacements": [replacement],
        }
        changes = {
            "parent": {"request": "parent"},
            "edits": {"qwen": accepted, "llama": {"accepted": False}},
        }
        self.assertEqual(
            build_pool(library, changes), [source, source.replace(".x", ".y")]
        )
        accepted["sourceSha256"] = digest(source)
        with self.assertRaisesRegex(ValueError, "invalid compiled edit"):
            build_pool(library, changes)

    def test_candidate_must_pass_every_public_example_to_be_printed(self):
        with (
            patch("migrate.emit_filters", return_value=[["a"], ["b"]]),
            patch("migrate.execute") as run,
        ):

            def out(value):
                return {"status": "ok", "value": value}

            run.return_value = [[out(1), out(3)], [out(1), out(2)]]
            self.assertEqual(migrate(None, "n", [{"n": 1}, {"n": 2}], ["A", "B"]), "b")
            run.return_value = [[out(1), out(3)], [out(1), {"status": "no-output"}]]
            self.assertIsNone(migrate(None, "n", [{"n": 1}, {"n": 2}], ["A", "B"]))
            with self.assertRaisesRegex(ValueError, "nonempty"):
                migrate(None, "n", [], ["A"])


if __name__ == "__main__":
    unittest.main()
