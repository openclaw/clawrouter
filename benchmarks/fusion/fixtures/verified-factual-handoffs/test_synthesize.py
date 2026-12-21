import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from synthesize import (
    GPT,
    QWEN,
    WRITER,
    Journal,
    checked_run,
    draft_exposure,
    exact,
    joint_counts,
    key,
    writer_request,
)


def row(a, b):
    return (
        {"problem": "Which city?", "answer": "Lima"},
        {("test", QWEN): {"raw_output": a}, ("test", GPT): {"raw_output": b}},
    )


class SynthesisTests(unittest.TestCase):
    def test_new_answer_receipts_are_private(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "user-run.jsonl"
            journal = Journal(path, True)
            try:
                self.assertEqual(path.stat().st_mode & 0o077, 0)
            finally:
                journal.file.close()

    def test_blind_and_counterbalanced_writer_prompts(self):
        official, arms = row("Qwen draft", "GPT draft")

        def fields(pos, name):
            req = writer_request(pos, official["problem"], arms, name)
            self.assertEqual(req["model"], WRITER)
            return json.loads(req["messages"][1]["content"])

        self.assertEqual(fields(0, "blind"), {"question": "Which city?", "drafts": []})
        self.assertEqual(fields(0, "both")["drafts"], ["Qwen draft", "GPT draft"])
        self.assertEqual(fields(1, "both")["drafts"], ["GPT draft", "Qwen draft"])
        self.assertEqual(fields(1, "qwen")["drafts"], ["Qwen draft"])
        self.assertEqual(
            draft_exposure(
                [
                    row("Paris", " paris "),
                    row("Lima", "Rome"),
                    row("Generation failed: x", "Lima"),
                ]
            ),
            {"two_usable": 2, "two_usable_and_distinct": 1},
        )

    def test_exact_and_joint_accounting(self):
        self.assertTrue(exact(" **Lima** ", "Lima"))
        self.assertFalse(exact(".5", "5"))
        self.assertFalse(exact("Lima or Rome", "Lima"))
        self.assertFalse(exact("", "!"))
        results = {"qwen": list("ABAB"), "gpt": list("AABB"), "both": list("ABAA")}
        self.assertEqual(
            joint_counts(results),
            {
                "0": {"cases": 1, "joint_correct": 1},
                "1": {"cases": 2, "joint_correct": 1},
                "2": {"cases": 1, "joint_correct": 1},
            },
        )

    def test_unfinished_request_is_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "calls"
            path.write_text(
                json.dumps({"key": "k", "event": "start", "model": WRITER}) + "\n"
            )
            with self.assertRaisesRegex(ValueError, "unreconciled"):
                Journal(path, True)
            self.assertEqual(len(path.read_text().splitlines()), 1)

    def test_seal_detects_changed_answers_and_sealed_acquire_is_offline(self):
        req = writer_request(0, "Which city?", row("a", "b")[1], "blind")
        start = {"event": "start", "model": WRITER, "key": key(req)}
        finish = {
            **start,
            "event": "finish",
            "answer": "Lima",
            "prompt_tokens": 4,
            "output_tokens": 2,
            "stop": "stop",
        }
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "journal"
            p.write_text("".join(json.dumps(e) + "\n" for e in [start, finish]))
            with (
                patch(
                    "synthesize.run",
                    side_effect=lambda _, j: {"answer": j.ask(req)["answer"]},
                ),
                patch(
                    "synthesize.check_installed",
                    side_effect=AssertionError("unexpected live call"),
                ),
            ):
                sealed = checked_run([], p, "seal")
                self.assertEqual(checked_run([], p, "acquire"), sealed)
                self.assertEqual(
                    checked_run([], p, "replay", sealed["journal_sha256"]), sealed
                )
                p.write_text(p.read_text().replace("Lima", "Roma"))
                with self.assertRaisesRegex(ValueError, "checksum"):
                    checked_run([], p, "acquire")
