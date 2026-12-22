"""Collect or replay checksum-bound query translations on the local Ollama endpoint."""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

from corpus import encode, frozen
from inputs import HERE

sys.path.insert(0, str(HERE.parent / "verified-factual-handoffs"))
from local_receipts import JUDGE, PINS, WRITER, checked_run, key

MODELS = {"qwen": JUDGE, "llama": WRITER, "gemma": "gemma4:e2b-it-q4_K_M"}
PINS = {
    **PINS,
    MODELS["gemma"]: "b37049369adfe3d2b653af0ab301a062ca5cbe96ace6aa0d3f2559ee9b563fc2",
}
SYSTEM = (
    "Translate a JMESPath query into a jq 1.8 filter for a JSON data pipeline. "
    "Preserve the source query on other inputs, including missing fields, projections and array order. "
    "Return exactly one JSON value per input. Output only the jq filter."
)


def wire(v):
    # Preserve insertion order for object-value projections in both runtimes.
    return json.dumps(v, ensure_ascii=True, separators=(",", ":"), allow_nan=False)


def messages(task):
    source = task["public"][0]
    prompt = (
        f"JMESPath:\n{task['expression']}\nExample input:\n{wire(source['input'])}"
        f"\nExample result:\n{wire(source['expected'])}"
    )
    return [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]


def request(family, seed, msgs):
    return {
        "model": MODELS[family],
        "messages": msgs,
        "think": False,
        "stream": False,
        "keep_alive": "2m",
        "options": {
            "seed": seed,
            "temperature": 0.35,
            "num_ctx": 4096,
            "num_predict": 256,
        },
    }


def capture(cache, stage, jobs, mode, *, timeout_seconds=300):
    by_key = {key(req): req for req in jobs.values()}
    if len(by_key) != len(jobs):
        raise ValueError("duplicate draw requested")

    def collect(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign request in journal")
        order = sorted(items, key=lambda k: (items[k]["model"], k))
        return {
            "records": {
                k: journal.ask(items[k], timeout_seconds=timeout_seconds) for k in order
            }
        }

    out = checked_run(
        by_key,
        cache / f"migration-{stage}.jsonl",
        mode,
        pins=PINS,
        models=sorted({v["model"] for v in jobs.values()}),
        evaluate=collect,
    )
    return out["journal_sha256"], {
        label: (key(req), out["records"][key(req)]) for label, req in jobs.items()
    }


def direct(cache, mode):
    jobs = {
        (t["id"], family): request(family, 37 if family == "qwen" else 113, messages(t))
        for t in frozen(cache)
        for family in MODELS
    }
    return capture(cache, "direct", jobs, mode)


def program(draw):
    if draw["stop"] != "stop" or draw["message_role"] != "assistant":
        return None
    answer = draw["answer"].strip()
    fence = re.fullmatch(r"```(?:jq|text)?[ \t]*\n(.*?)\n```", answer, re.DOTALL)
    if fence:
        answer = fence[1].strip()
    return answer or None


def stamp(request_key, draw):
    return {
        "request": request_key,
        "answerSha256": hashlib.sha256(draw["answer"].encode()).hexdigest(),
        "stop": draw["stop"],
        "promptTokens": draw["prompt_tokens"],
        "outputTokens": draw["output_tokens"],
        "elapsedNs": draw["elapsed_ns"],
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    args = p.parse_args()
    seal, receipts = direct(args.cache, "acquire" if args.acquire else "replay")
    print(encode({"seal": seal, "requests": len(receipts)}))
