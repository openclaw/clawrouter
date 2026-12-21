"""Compare six strict source-anchored drafts to their frozen range-edit controls."""

import argparse
import json
import subprocess
from pathlib import Path

import run
from corpus import HERE, score

INSTRUCTIONS = (
    "Return JSON with an edits array against the numbered ORIGINAL file. Each "
    "{path,startLine,search,replace} replaces exact original text at the beginning "
    "of startLine (1-based) in index.js. Copy the search text exactly, including "
    "tabs, spaces and newlines. Exclude display line numbers from both strings. "
    "Use one to eight nonoverlapping edits. Keep the rest of the module."
)


def contract(mode, data=None):
    result = subprocess.run(
        ["node", str(HERE / "anchor-contract.mjs"), mode],
        input=run.encode(data),
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(result.stdout)


def request(task, ctx, model, schema):
    msg = run.initial(task, ctx)
    if msg["content"].count(run.EDIT_FORMAT) != 1:
        raise ValueError("numbered control prompt changed")
    msg["content"] = msg["content"].replace(run.EDIT_FORMAT, INSTRUCTIONS)
    req = run.ask(model, [msg])
    req["format"] = schema
    return req


def summarize(task, code, ctx):
    metrics = score(task, code, ctx)
    return {
        "applied": code is not None,
        "changed": code is not None and code != ctx["parent"],
        "executable": metrics["public"]["executable"],
        "solved": run.complete(metrics),
        "passed": {k: g["passed"] for k, g in metrics.items()},
    }


def compare(cache, mode):
    ctxs = run.qualify(cache)
    study = json.loads((HERE / "results.json").read_bytes())
    schema = contract("schema")
    requests = {
        (task, family): request(task, ctx, model, schema)
        for task, ctx in ctxs.items()
        for family, (model, _) in run.PATHS.items()
        if family != "mixed"
    }
    if len(requests) != 6:
        raise ValueError("unexpected panel")
    if mode == "verify":
        published = json.loads((HERE / "anchor-results.json").read_bytes())
        seal = published["journal_sha256"]
        receipts = {}
        for (task, family), req in requests.items():
            entry = published["cases"][task][family]
            meta = entry["anchor"]
            if meta["request"] != run.key(req):
                raise ValueError("wrong anchored request")
            if meta["stop"] != "stop" and entry["anchored_patch"] is not None:
                raise ValueError("non-final answer used as a patch")
            receipts[task, family] = {
                **meta,
                "model": req["model"],
                "key": meta["request"],
                "patch": entry["anchored_patch"],
            }
    else:
        receipts, seal = run.stage(cache, mode, "anchored-draft", requests)
    cases = {}
    for (task, family), r in receipts.items():
        ctx = ctxs[task]
        parent = ctx["parent"]
        patch = r["patch"] if mode == "verify" else run.parse(r)
        source = contract(
            "apply",
            {"original": parent, "digest": run.sha(parent.encode()), "patch": patch},
        )
        old = study["cases"][task][family]
        prior = study["usage"][old["ids"][0]]
        if old["ids"][0] != run.key(run.ask(r["model"], [run.initial(task, ctx)])):
            raise ValueError("unmatched draft control")
        row = {}
        for arm, artifact, receipt, ident in (
            (
                "range",
                run.apply(parent, study["edits"].get(old["draft"])),
                prior,
                old["ids"][0],
            ),
            ("anchor", source, r, r["key"]),
        ):
            row[arm] = {
                **summarize(task, artifact, ctx),
                **{k: receipt[k] for k in ("stop", "prompt_tokens", "output_tokens")},
                "request": ident,
            }
        row["anchored_patch"] = patch
        cases.setdefault(task, {})[family] = row
    return {"journal_sha256": seal, "models": run.PINS, "cases": cases}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay", "verify"])
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(json.dumps(compare(args.cache, args.mode), sort_keys=True, indent=2))
