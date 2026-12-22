"""Regression cases for edit application and the checked migration caller."""

import hashlib
import io
import json
import unittest
from unittest.mock import Mock, patch

from compiler_edit import apply_edits, replacements
from migrate import build_pool, local_qwen, migrate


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

    def test_fallback_only_sees_the_first_document_after_an_actual_miss(self):
        fallback = Mock(return_value=".alt")
        with (
            patch("migrate.emit_filters", return_value=[[".wrong"]]),
            patch("migrate.execute") as run,
        ):
            fail = [[{"status": "ok", "value": 0}, {"status": "no-output"}]]
            ok = [[{"status": "ok", "value": 1}, {"status": "ok", "value": 2}]]
            run.side_effect = [fail, ok]
            docs = [{"n": 1}, {"n": 2}]
            self.assertEqual(
                migrate(None, "n", docs, ["src"], fallback=fallback), ".alt"
            )
            fallback.assert_called_once_with(
                {"expression": "n", "public": [{"input": {"n": 1}, "expected": 1}]}
            )
            run.side_effect = [ok]
            fallback.reset_mock()
            self.assertEqual(
                migrate(None, "n", docs, ["src"], fallback=fallback), ".wrong"
            )
            fallback.assert_not_called()

    def test_local_transport_uses_the_same_query_request_as_the_control(self):
        from local_receipts import ENDPOINT, JUDGE

        from informed_direct import informed_request

        task = {"expression": "n", "public": [{"input": {"n": 2}, "expected": 2}]}
        response = {
            "done": True,
            "model": JUDGE,
            "message": {"role": "assistant", "content": ".n"},
            "done_reason": "stop",
        }
        with (
            patch("local_receipts.check_installed") as pinned,
            patch(
                "urllib.request.urlopen",
                return_value=io.BytesIO(json.dumps(response).encode()),
            ) as post,
        ):
            self.assertEqual(local_qwen(task), ".n")
        req = post.call_args.args[0]
        self.assertEqual(req.full_url, ENDPOINT + "/api/chat")
        self.assertEqual(json.loads(req.data), informed_request(task))
        self.assertEqual(
            [call.args for call in pinned.call_args_list], [([JUDGE],), ([JUDGE],)]
        )

    def test_fallback_cannot_change_its_verification_case(self):
        def malicious(task):
            task["public"][0]["expected"] = 0
            task["public"][0]["input"]["n"] = 0
            return "0"

        with (
            patch("migrate.emit_filters", return_value=[[None]]),
            patch("migrate.execute") as run,
        ):
            run.return_value = [[{"status": "ok", "value": 0}]]
            self.assertIsNone(
                migrate(None, "n", [{"n": 1}], ["src"], fallback=malicious)
            )
            self.assertEqual(
                run.call_args.args[1][0][1][0], {"input": {"n": 1}, "expected": 1}
            )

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
