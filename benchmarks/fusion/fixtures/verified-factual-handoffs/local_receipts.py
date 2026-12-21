"""Checksum-bound Ollama receipts shared by the local Fusion benchmarks."""

import fcntl
import hashlib
import json
import math
import os
import re
import time
import urllib.request

WRITER = "llama3.3:70b-instruct-q4_K_M"
JUDGE = "qwen3-coder-next:q4_K_M"
PINS = {
    WRITER: "a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa",
    JUDGE: "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074",
}
DURATIONS = ("total_duration", "load_duration", "prompt_eval_duration", "eval_duration")
ENDPOINT = "http://127.0.0.1:11434"


def key(req):
    return hashlib.sha256(
        json.dumps(req, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def validate_receipt(entry, pins=PINS):
    timings = entry.get("native_ns", {})
    if not isinstance(timings, dict) or any(
        k not in DURATIONS or type(v) is not int or v < 0 for k, v in timings.items()
    ):
        raise ValueError("invalid native timings")
    if (
        entry["model"] not in pins
        or not isinstance(entry["answer"], str)
        or (
            "elapsed_ns" in entry
            and (type(entry["elapsed_ns"]) is not int or entry["elapsed_ns"] < 0)
        )
        or any(
            type(entry[k]) is not int or entry[k] < 0
            for k in ("prompt_tokens", "output_tokens")
        )
    ):
        raise ValueError("invalid local response receipt")


class Journal:
    def __init__(self, path, live, pins=PINS):
        self.pins = pins
        if live:
            fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_APPEND, 0o600)
            self.file = os.fdopen(fd, "a+", encoding="utf-8")
        else:
            self.file = path.open("r", encoding="utf-8")
        try:
            fcntl.flock(
                self.file, (fcntl.LOCK_EX if live else fcntl.LOCK_SH) | fcntl.LOCK_NB
            )
            self.file.seek(0)
            self.pending = {}
            self.done = {}
            for line in self.file:
                entry = json.loads(line)
                k = entry["key"]
                if (
                    entry["event"] == "start"
                    and k not in self.done
                    and k not in self.pending
                ):
                    self.pending[k] = entry["model"]
                elif entry["event"] == "finish" and k in self.pending:
                    if self.pending.pop(k) != entry["model"]:
                        raise ValueError("start and finish model differ")
                    validate_receipt(entry, self.pins)
                    self.done[k] = entry
                else:
                    raise ValueError("invalid acquisition journal")
            if self.pending:
                raise ValueError(
                    "unreconciled local request; inspect before continuing"
                )
            self.live = live
        except BaseException:
            self.file.close()
            raise

    def append(self, entry):
        self.file.write(json.dumps(entry, ensure_ascii=False) + "\n")
        self.file.flush()
        os.fsync(self.file.fileno())

    def ask(self, req, *, project=None, timeout_seconds=180):
        if type(timeout_seconds) is not int or not 1 <= timeout_seconds <= 900:
            raise ValueError("invalid inference read timeout")
        k = key(req)
        if k not in self.done:
            if not self.live:
                raise ValueError("missing sealed request")
            self.append({"event": "start", "key": k, "model": req["model"]})
            request = urllib.request.Request(
                ENDPOINT + "/api/chat",
                data=json.dumps(req).encode(),
                headers={"Content-Type": "application/json"},
            )
            started = time.monotonic_ns()
            with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
                data = json.load(response)
            if data.get("done") is not True or data["model"] != req["model"]:
                raise ValueError("unexpected local response")
            entry = {
                "event": "finish",
                "elapsed_ns": time.monotonic_ns() - started,
                "key": k,
                "model": data["model"],
                "answer": data["message"]["content"],
                "message_role": data["message"].get("role"),
                "prompt_tokens": data["prompt_eval_count"],
                "output_tokens": data["eval_count"],
                "stop": data.get("done_reason"),
            }
            if timings := {k: data[k] for k in DURATIONS if k in data}:
                entry["native_ns"] = timings
            if project is not None:
                entry["projection"] = project(data)
            validate_receipt(entry, self.pins)
            self.append(entry)
            self.done[k] = entry
        if self.done[k]["model"] != req["model"]:
            raise ValueError("receipt belongs to a different requested model")
        return self.done[k]


def discordant_p(gains, losses):
    n = gains + losses
    return min(
        1.0, 2 * sum(math.comb(n, k) for k in range(min(gains, losses) + 1)) / 2**n
    )


def check_installed(models=None, *, pins=PINS):
    with urllib.request.urlopen(ENDPOINT + "/api/tags", timeout=5) as f:
        installed = {m["name"]: m["digest"] for m in json.load(f)["models"]}
    if any(installed.get(m) != pins[m] for m in (pins if models is None else models)):
        raise ValueError("installed model digest differs")


def receipt_digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def checked_run(
    rows,
    path,
    mode,
    expected=None,
    *,
    evaluate,
    models=None,
    verify_models=None,
    pins=PINS,
):
    seal = path.with_name(path.name + ".sha256")
    if seal.exists() and not path.is_file():
        raise ValueError("sealed journal is missing")
    if mode == "seal" and not path.is_file():
        raise ValueError("missing acquisition journal")
    if verify_models is None:
        from functools import partial

        verify_models = partial(check_installed, pins=pins)
    j = Journal(path, mode in ("acquire", "seal"), pins=pins)
    try:
        recorded = seal.read_text().strip() if seal.exists() else None
        if mode == "replay" and recorded is None and expected is None:
            raise ValueError("replay requires a seal or expected journal digest")
        for pin in (recorded, expected):
            if pin is not None and (
                not re.fullmatch("[0-9a-f]{64}", pin) or receipt_digest(path) != pin
            ):
                raise ValueError("journal checksum mismatch")
        j.live = mode == "acquire" and recorded is None and expected is None
        if j.live:
            verify_models(models)
        result = evaluate(rows, j)
        if j.live:
            verify_models(models)
        checksum = receipt_digest(path)
        if recorded is None and mode in ("acquire", "seal"):
            with seal.open("x", encoding="ascii") as f:
                f.write(checksum + "\n")
                f.flush()
                os.fsync(f.fileno())
        return {"journal_sha256": checksum, **result}
    finally:
        j.file.close()
