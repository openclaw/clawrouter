"""Collect or replay matched large-model draws on independent Pandas problems."""

import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path

from replay import HERE, pinned

sys.path.insert(0, str(HERE.parent / "verified-factual-handoffs"))
from local_receipts import JUDGE, PINS, WRITER, checked_run, key

FAMILIES = {"qwen": JUDGE, "llama": WRITER}
SEEDS = {"first": 37, "second": 113}
PARTS = {"initial": slice(0, 24), "transfer": slice(24, 64)}
INSTRUCTION = (
    "Complete the Pandas solution at the end of the supplied problem. "
    "Use the existing input variables and assign the requested result. "
    "Return only the Python code to insert. Do not recreate the example input."
)


def tasks(cache, part):
    data = gzip.decompress(pinned(cache, "data/ds1000.jsonl.gz", False))
    eligible = [
        t
        for t in map(json.loads, data.splitlines())
        if t["metadata"]["library"] == "Pandas"
        and t["metadata"]["test_case_cnt"] >= 2
        and "test_string(" not in t["code_context"]
    ]

    def rank(t):
        ident = t["metadata"]["problem_id"]
        return hashlib.sha256(f"ds1000-equal-draw-v1/{ident}".encode()).digest()

    origins = {}
    for t in sorted(eligible, key=rank):
        origins.setdefault(t["metadata"]["perturbation_origin_id"], t)
    if (len(eligible), len(origins)) != (178, 64):
        raise ValueError("origin inventory changed")
    return list(origins.values())[PARTS[part]]


def requests(cache, part):
    result = {}
    for t in tasks(cache, part):
        for family, model in FAMILIES.items():
            for draw, seed in SEEDS.items():
                label = f"{t['metadata']['problem_id']}/{family}/{draw}"
                result[label] = {
                    "model": model,
                    "messages": [
                        {"role": "system", "content": INSTRUCTION},
                        {"role": "user", "content": t["prompt"]},
                    ],
                    "stream": False,
                    "think": False,
                    "options": {
                        "temperature": 0.35,
                        "seed": seed,
                        "num_ctx": 8192,
                        "num_predict": 512,
                    },
                    "keep_alive": "2m",
                }
    return result


def projection(response):
    message = response["message"]
    return {
        "deliverable": message.get("role") == "assistant"
        and not any(message.get(k) for k in ("refusal", "tool_calls", "function_call"))
    }


def acquire(cache, part, mode):
    jobs = requests(cache, part)
    inventory = {key(req): req for req in jobs.values()}
    if len(inventory) != len(jobs):
        raise ValueError("matched draws unexpectedly alias")

    def run(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign request in journal")
        records = {}
        for model in FAMILIES.values():
            for ident, req in sorted(items.items()):
                if req["model"] != model:
                    continue
                receipt = journal.ask(req, project=projection, timeout_seconds=600)
                answer = receipt["answer"]
                records[ident] = {
                    **{
                        k: receipt[k]
                        for k in (
                            "model",
                            "stop",
                            "prompt_tokens",
                            "output_tokens",
                            "elapsed_ns",
                        )
                    },
                    "answer": answer
                    if receipt["stop"] == "stop"
                    and receipt["projection"]["deliverable"]
                    else None,
                    "answer_sha256": hashlib.sha256(answer.encode()).hexdigest(),
                }
        return {"records": records}

    result = checked_run(
        inventory,
        cache / f"pandas-matched-draws-{part}.jsonl",
        mode,
        models=tuple(FAMILIES.values()),
        evaluate=run,
    )
    return {
        "models": PINS,
        "seal": result["journal_sha256"],
        "requests": {label: key(req) for label, req in jobs.items()},
        "records": result["records"],
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("part", choices=PARTS)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(
        json.dumps(acquire(args.cache, args.part, args.mode), indent=2, sort_keys=True)
    )
