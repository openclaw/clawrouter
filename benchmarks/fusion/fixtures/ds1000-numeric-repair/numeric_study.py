"""Freeze numerical DS-1000 origins, observe the public case and acquire matched draws."""

import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "ds1000-pandas-pairs"))
from checked_repair import ask_messages
from matched_draws import FAMILIES, checked_run, key, projection
from matched_report import postprocessor
from replay import grade, pinned

INSTRUCTION = (
    "Complete the numerical Python solution at the end of the supplied problem. "
    "Use the existing input variables and assign the requested result. Use the Python standard library, "
    "NumPy, SciPy or pandas. Return only the Python code to insert. Do not recreate the example input."
)
LIBRARIES = {"Numpy", "Scipy"}
ARMS = {
    "qwenBlind": ("qwen", False),
    "qwenRepair": ("qwen", True),
    "llamaBlind": ("llama", False),
    "llamaRepair": ("llama", True),
}


def read(name):
    return json.loads((HERE / name).read_bytes())


def origins(cache):
    rows = list(
        map(
            json.loads,
            gzip.decompress(pinned(cache, "data/ds1000.jsonl.gz", False)).splitlines(),
        )
    )

    def rank(row):
        return hashlib.sha256(
            f"array-repair-v1/{row['metadata']['problem_id']}".encode()
        ).digest()

    result = {}
    for r in sorted(rows, key=rank):
        m = r["metadata"]
        if (
            m["library"] in LIBRARIES
            and m["test_case_cnt"] >= 2
            and "test_string(" not in r["code_context"]
        ):
            result.setdefault((m["library"], m["perturbation_origin_id"]), r)
    if len(result) != 83:
        raise ValueError("unexpected representative inventory")
    return list(result.values())


def batch_item(t):
    m = t["metadata"]
    return {
        "id": m["problem_id"],
        "count": m["test_case_cnt"],
        "context": t["code_context"],
        "reference": t["reference_code"],
    }


def inventory(cache):
    source = origins(cache)
    observed = grade(
        cache,
        {"panel": "reference-inventory", "tasks": [batch_item(t) for t in source]},
    )
    result = []
    for t, r in zip(source, observed, strict=True):
        m = t["metadata"]
        if m["problem_id"] != r["id"] or len(r["outcomes"]) != m["test_case_cnt"] + 1:
            raise ValueError("invalid reference inventory")
        result.append(
            {**r, "origin": m["perturbation_origin_id"], "library": m["library"]}
        )
    return result


def qualified(cache):
    result = []
    for t, r in zip(origins(cache), read("reference-inventory.json"), strict=True):
        m = t["metadata"]
        if (r["id"], r["origin"], r["library"], len(r["outcomes"])) != (
            m["problem_id"],
            m["perturbation_origin_id"],
            m["library"],
            m["test_case_cnt"] + 1,
        ):
            raise ValueError("reference does not match source")
        if all(v == "pass" for v in r["outcomes"]):
            result.append(t)
    return result


def request(model, seed, messages):
    return {
        "model": FAMILIES[model],
        "messages": messages,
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


def original_messages(t):
    return [
        {"role": "system", "content": INSTRUCTION},
        {"role": "user", "content": t["prompt"]},
    ]


def capture(cache, stage, mode, jobs):
    by_key = {key(v): v for v in jobs.values()}
    if len(by_key) != len(jobs):
        raise ValueError("numeric requests overlap")

    def evaluate(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("unrecognized numeric request")
        records = {}
        # Group by model so the 70B weights are loaded once per stage.
        for ident in sorted(items, key=lambda k: (items[k]["model"], k)):
            records[ident] = journal.ask(
                items[ident], project=projection, timeout_seconds=600
            )
        return {"records": records}

    models = tuple(sorted({j["model"] for j in jobs.values()}))
    native = checked_run(
        by_key,
        cache / f"numeric-repair-v1-{stage}.jsonl",
        mode,
        models=models,
        evaluate=evaluate,
    )
    return {
        "seal": native["journal_sha256"],
        "records": native["records"],
        "names": {n: key(v) for n, v in jobs.items()},
    }


def anchors(cache, mode):
    jobs = {
        str(t["metadata"]["problem_id"]): request("qwen", 37, original_messages(t))
        for t in qualified(cache)
    }
    return capture(cache, "anchors", mode, jobs)


def record(a, name):
    ident = a["names"][name]
    return ident, a["records"][ident]


def delivered(r):
    return (
        r["answer"] if r["stop"] == "stop" and r["projection"]["deliverable"] else None
    )


def public_cases(cache, source, a):
    batch = []
    for t in source:
        row = batch_item(t)
        _, r = record(a, str(row["id"]))
        batch.append({**row, "anchor": delivered(r)})
    pp = postprocessor(cache)
    observed = grade(
        cache, {"panel": "matched-public-errors", "tasks": batch, "postprocessor": pp}
    )
    if [r["id"] for r in observed] != [r["id"] for r in batch]:
        raise ValueError("unmatched public observations")
    failing = [
        t for t, o in zip(batch, observed, strict=True) if o["category"] != "pass"
    ]
    values = grade(
        cache, {"tasks": failing, "postprocessor": pp}, runner="feedback_judge.py"
    )
    if [r["id"] for r in values] != [r["id"] for r in failing]:
        raise ValueError("unmatched public repair examples")
    return observed, {r["id"]: r for r in values}


def public_report(a, observed, values):
    return {
        "anchorSeal": a["seal"],
        "rows": observed,
        "feedbackSha256": hashlib.sha256(
            json.dumps(values, sort_keys=True).encode()
        ).hexdigest(),
    }


def attempts(cache, mode):
    source = qualified(cache)
    a = anchors(cache, "replay")
    observed, values = public_cases(cache, source, a)
    if public_report(a, observed, values) != read("public-observations.json"):
        raise ValueError("public cases or repair messages differ from the frozen panel")
    jobs = {}
    for t in source:
        ident = t["metadata"]["problem_id"]
        if ident not in values:
            continue
        _, r = record(a, str(ident))
        base = original_messages(t)
        repair = ask_messages(base, "repair", delivered(r), values[ident])
        for arm, (model, checked) in ARMS.items():
            jobs[f"{ident}/{arm}"] = request(model, 113, repair if checked else base)
    return capture(cache, "attempts", mode, jobs), observed, values


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("inventory", "anchors", "public", "attempts"))
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    args = p.parse_args()
    mode = "acquire" if args.acquire else "replay"
    if args.action == "inventory":
        out = inventory(args.cache)
    elif args.action == "public":
        a = anchors(args.cache, "replay")
        observed, values = public_cases(args.cache, qualified(args.cache), a)
        out = public_report(a, observed, values)
    else:
        a = (
            anchors(args.cache, mode)
            if args.action == "anchors"
            else attempts(args.cache, mode)[0]
        )
        out = {"seal": a["seal"], "requests": len(a["names"])}
    print(json.dumps(out, sort_keys=True, indent=2))
