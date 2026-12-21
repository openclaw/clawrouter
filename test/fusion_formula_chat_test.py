import json
import os
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

CLI = Path(__file__).resolve().parents[1] / "scripts" / "fusion_formula_recovery.py"


def completion(formula, *, finish="stop", **message):
    return {
        "choices": [
            {
                "finish_reason": finish,
                "message": {
                    "role": "assistant",
                    "content": json.dumps({"formula": formula}),
                    **message,
                },
            }
        ],
        "usage": {"prompt_tokens": 34, "completion_tokens": 8},
    }


class FormulaChat(unittest.TestCase):
    def setUp(self):
        self.seen = []
        self.replies = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(handler):
                request = json.loads(
                    handler.rfile.read(int(handler.headers["Content-Length"]))
                )
                self.seen.append(
                    (handler.path, handler.headers.get("Authorization"), request)
                )
                status, reply = self.replies.pop(0)
                handler.send_response(status)
                handler.send_header("Content-Type", "application/json")
                handler.end_headers()
                handler.wfile.write(json.dumps(reply).encode())

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{server.server_port}/v1/"
        thread = threading.Thread(
            target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        )
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def invoke(self, rows, *, key=None):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "input.json"
            path.write_text(json.dumps({"examples": rows}))
            env = {**os.environ}
            env.pop("FUSION_FIXTURE_BEARER", None)
            if key is not None:
                env["FUSION_FIXTURE_BEARER"] = key
            return subprocess.run(
                [
                    sys.executable,
                    CLI,
                    path,
                    "--model",
                    "fixture",
                    "--base-url",
                    self.url,
                    "--api-key-env",
                    "FUSION_FIXTURE_BEARER",
                ],
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )

    def test_local_match_skips_key_lookup_and_http(self):
        rows = [{"fields": {"A": x}, "value": x + 7} for x in (1, 4, 8)]
        proc = self.invoke(rows)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertFalse(json.loads(proc.stdout)["model_called"])
        self.assertEqual(self.seen, [])

    def test_post_checked_formula_and_preserve_numeric_precision(self):
        xs = (1, 4, 10000000000000001)
        rows = [{"fields": {"A": x}, "value": str(x * x + 7)} for x in xs]
        self.replies.append((200, completion("A*A+7")))
        proc = self.invoke(rows, key="fixture-only")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            json.loads(proc.stdout),
            {
                "status": "model",
                "formula": "A*A+7",
                "model_called": True,
                "usage": {"prompt_tokens": 34, "completion_tokens": 8},
            },
        )
        ((path, auth, body),) = self.seen
        self.assertEqual((path, auth), ("/v1/chat/completions", "Bearer fixture-only"))
        self.assertEqual(body["max_completion_tokens"], 96)
        self.assertEqual(body["response_format"]["json_schema"]["strict"], True)
        packet = json.loads(body["messages"][1]["content"])
        self.assertEqual(
            packet,
            {
                "examples": [
                    {"fields": {"A": str(x)}, "value": str(x * x + 7)} for x in xs
                ]
            },
        )

    def test_reject_wrong_incomplete_and_declined_formulas(self):
        rows = [{"fields": {"A": x}, "value": x * x + 7} for x in (1, 4, 8)]
        for reply in (
            completion("A"),
            completion("A*A+7", finish="length"),
            completion("A*A+7", refusal="declined"),
            completion("A*A+7", tool_calls=[{}]),
        ):
            self.replies.append((200, reply))
            proc = self.invoke(rows, key="fixture-only")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            result = json.loads(proc.stdout)
            self.assertEqual(
                (result["status"], result["formula"], result["model_called"]),
                ("unresolved", None, True),
            )

    def test_provider_error_envelope_invalidates_any_formula(self):
        rows = [{"fields": {"A": x}, "value": x * x + 7} for x in (1, 4, 8)]
        for level in ("response", "choice"):
            reply = completion("A*A+7")
            container = reply if level == "response" else reply["choices"][0]
            container["error"] = {"message": "fixture-private-response"}
            self.replies.append((200, reply))
            proc = self.invoke(rows, key="fixture-only")
            self.assertEqual(proc.returncode, 2)
            self.assertIn("completion error", proc.stderr)
            self.assertNotIn("fixture-private-response", proc.stderr)
            self.assertEqual(proc.stdout, "")
        self.assertEqual(len(self.seen), 2)

    def test_failure_is_reported_once_without_provider_body(self):
        rows = [{"fields": {"A": x}, "value": x * x + 7} for x in (1, 4, 8)]
        self.replies.append((503, {"detail": "fixture-private-response"}))
        proc = self.invoke(rows, key="fixture-only")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("HTTP 503", proc.stderr)
        self.assertNotIn("fixture-private-response", proc.stderr)
        self.assertNotIn("fixture-only", proc.stderr)
        self.assertEqual(len(self.seen), 1)
