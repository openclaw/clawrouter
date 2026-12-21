"""Acquire, replay and validate independent large-model repair proposals."""

import argparse
import json
import re
import sys
from pathlib import Path

from corpus import BRIEFS, HERE, digest, encode, implementation, pinned

sys.path.insert(0, str(HERE.parent / "verified-factual-handoffs"))
from local_receipts import JUDGE, PINS, WRITER, checked_run, key

FAMILIES = {"llama": WRITER, "qwen": JUDGE}
DRAWS = ("first", "second")


def request(task, parent, model, *, repeat, feedback=None):
    prompt = f"Repair this Python function. {BRIEFS[task]}\nReturn the complete Python implementation with the original function name. Output only executable Python.\n\nOriginal module:\n{parent}"
    if feedback is not None:
        prompt += (
            "\nA first writer already attempted this repair. Use its implementation and the observed public checks to revise the module.\n"
            + encode(feedback)
        )
    return {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
        "think": False,
        "options": {
            "temperature": 0.35 if repeat else 0,
            "seed": 113 if repeat else 37,
            "num_ctx": 8192,
            "num_predict": 768,
        },
        "keep_alive": "2m",
    }


def source(receipt):
    if receipt["stop"] != "stop" or not receipt["projection"]["deliverable"]:
        return None
    text = receipt["answer"].strip()
    match = re.fullmatch(
        r"```(?:python|py)?[ \t]*\r?\n(.*?)\r?\n```", text, re.IGNORECASE | re.DOTALL
    )
    return ((match[1] if match else text) + "\n") if text else None


def projection(reply):
    msg = reply["message"]
    return {
        "deliverable": msg.get("role") == "assistant"
        and not any(msg.get(k) for k in ("refusal", "tool_calls", "function_call"))
    }


def acquire(cache, mode, name, requests):
    wanted = {key(req): req for req in requests.values()}

    def evaluate(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign request in acquisition journal")
        records = {}
        for model in (JUDGE, WRITER):
            for ident, req in sorted(items.items()):
                if req["model"] != model:
                    continue
                receipt = journal.ask(req, project=projection, timeout_seconds=600)
                text = source(receipt)
                records[ident] = {
                    k: receipt[k]
                    for k in (
                        "model",
                        "stop",
                        "prompt_tokens",
                        "output_tokens",
                        "elapsed_ns",
                    )
                }
                records[ident].update(
                    source=text,
                    source_sha256=None if text is None else digest(text.encode()),
                )
        return {"records": records}

    result = checked_run(
        wanted,
        cache / (name + ".jsonl"),
        mode,
        models=tuple(FAMILIES.values()),
        evaluate=evaluate,
    )
    return {
        "models": PINS,
        "seal": result["journal_sha256"],
        "rows": {label: key(req) for label, req in requests.items()},
        "records": result["records"],
    }


def blind_requests(cache):
    requests = {}
    for task in BRIEFS:
        parent = implementation(pinned(cache, "python_programs/" + task + ".py"))
        for draw in DRAWS:
            for family, model in FAMILIES.items():
                requests["/".join((task, draw, family))] = request(
                    task, parent, model, repeat=draw == "second"
                )
    return requests


def validate(study, requests):
    expected = {label: key(req) for label, req in requests.items()}
    if (
        study["models"] != PINS
        or study["rows"] != expected
        or set(study["records"]) != set(expected.values())
        or not re.fullmatch("[a-f0-9]{64}", study["seal"])
    ):
        raise ValueError("unexpected request inventory")
    for label, ident in expected.items():
        r = study["records"][ident]
        code = r["source"]
        if (
            r["model"] != requests[label]["model"]
            or r["source_sha256"] != (None if code is None else digest(code.encode()))
            or (code is not None and r["stop"] != "stop")
        ):
            raise ValueError("invalid model or source receipt")
        if any(
            type(r[k]) is not int or r[k] < 0
            for k in ("prompt_tokens", "output_tokens", "elapsed_ns")
        ):
            raise ValueError("invalid usage")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay"])
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    requests = blind_requests(a.cache)
    study = acquire(a.cache, a.mode, "quix-blind", requests)
    validate(study, requests)
    print(json.dumps(study, sort_keys=True, indent=2))
