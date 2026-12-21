import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import whole_file as w
from bounded_advice import NOTE, editor_request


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

    def test_bounded_advice_is_labelled_without_changing_editor_budget(self):
        ctx = {"parent": "export default 1;", "checks": {"public": {"expected": [1]}}}
        req = editor_request("indent-string", ctx, "Use the correct line ending.")
        self.assertEqual(req["model"], w.run.JUDGE)
        self.assertIn(
            NOTE + "Use the correct line ending.", req["messages"][0]["content"]
        )
        self.assertEqual(
            req["options"], w.make_request("indent-string", ctx, "qwen")["options"]
        )
        with self.assertRaises(ValueError):
            editor_request("indent-string", ctx, " ")

    def test_orphaned_continuation_cannot_start_new_initial_requests(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder)
            (cache / "whole-file-resume.jsonl.sha256").write_text("a" * 64)
            with patch.object(w, "stage") as dispatch:
                for original in (None, b"modified"):
                    if original is not None:
                        (cache / "whole-file-initial.jsonl").write_bytes(original)
                    with self.assertRaisesRegex(ValueError, "original journal"):
                        w.initial_stage(cache, "acquire", {})
                dispatch.assert_not_called()

    def test_timeout_continuation_skips_every_started_request(self):
        requests = {
            name: {"model": w.run.WRITER, "messages": [name]}
            for name in ("finished", "timed_out", "unattempted")
        }
        finished = w.run.key(requests["finished"])
        lost = w.run.key(requests["timed_out"])
        start = {"event": "start", "key": finished, "model": w.run.WRITER}
        receipt = {
            **start,
            "event": "finish",
            "answer": "ok",
            "prompt_tokens": 1,
            "output_tokens": 1,
        }
        contents = "".join(
            json.dumps(x) + "\n" for x in (start, receipt, {**start, "key": lost})
        ).encode()

        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder)
            journal = cache / "whole-file-initial.jsonl"
            journal.write_bytes(contents)
            with (
                patch.object(w, "TIMEOUT_JOURNAL", w.run.sha(contents)),
                patch.object(w, "TIMEOUT_REQUEST", lost),
                patch.object(
                    w,
                    "stage",
                    return_value=({"unattempted": {"stop": "stop"}}, "new-seal"),
                ) as resume,
            ):
                rows, seals = w.initial_stage(cache, "replay", requests)
            resume.assert_called_once_with(
                cache,
                "replay",
                "whole-file-resume",
                {"unattempted": requests["unattempted"]},
            )
            self.assertEqual(rows["finished"], receipt)
            self.assertIsNone(rows["timed_out"]["prompt_tokens"])
            self.assertEqual(rows["timed_out"]["stop"], "transport_timeout")
            self.assertEqual(seals, [w.run.sha(contents), "new-seal"])
            self.assertEqual(journal.read_bytes(), contents)

    def test_crossed_request_ids_cannot_be_relabelled(self):
        task = "indent-string"
        ctx = {"parent": "export default 1;", "checks": {"public": {"expected": [1]}}}
        template = {
            "models": w.run.PINS,
            "seals": ["a" * 64, "b" * 64],
            "usage": {},
            "cases": {task: {}},
        }
        source_hash = w.run.sha(ctx["parent"].encode())
        for editor in w.FAMILIES:
            for planner in (None, *w.FAMILIES):
                ids = []
                if planner:
                    plan_id = w.run.key(w.make_request(task, ctx, planner, plan=True))
                    template["usage"][plan_id] = {
                        "model": w.FAMILIES[planner],
                        "advice": planner,
                        "stop": "stop",
                        "prompt_tokens": 1,
                        "output_tokens": 2,
                        "elapsed_ns": 3,
                    }
                    ids.append(plan_id)
                edit_id = w.run.key(w.make_request(task, ctx, editor, advice=planner))
                ids.append(edit_id)
                template["usage"][edit_id] = {
                    "model": w.FAMILIES[editor],
                    "source_sha256": source_hash,
                    "stop": "stop",
                    "prompt_tokens": 4,
                    "output_tokens": 5,
                    "elapsed_ns": 6,
                }
                arm = planner + "-to-" + editor if planner else "direct-" + editor
                template["cases"][task][arm] = {
                    "requests": ids,
                    "delta": [],
                    "source_sha256": source_hash,
                }

        with (
            patch.object(w.run, "qualify", return_value={task: ctx}),
            patch.object(w, "score", return_value={}),
            patch.object(w.run, "complete", return_value=False),
        ):
            self.assertEqual(
                w.regrade(None, template)[task]["qwen-to-llama"]["serial_request_ns"], 9
            )
            altered = copy.deepcopy(template)
            del altered["cases"][task]["direct-qwen"]
            with self.assertRaisesRegex(ValueError, "arm"):
                w.regrade(None, altered)
            altered = copy.deepcopy(template)
            altered["cases"][task]["qwen-to-llama"] = altered["cases"][task][
                "llama-to-llama"
            ]
            with self.assertRaisesRegex(ValueError, "sequence"):
                w.regrade(None, altered)
