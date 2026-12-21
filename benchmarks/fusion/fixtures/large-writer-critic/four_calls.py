"""Compare the successful mixed revision with two four-read single-family controls."""

import argparse
import json
from pathlib import Path

from locale_repair import PRIMARY, request, score, setup
from study import (
    JUDGE,
    MODELS,
    WRITER,
    apply,
    checked_run,
    collect,
    encode,
    key,
    parse,
    sha,
)
from tasks import HERE, read_pinned

MIXED = "llama_draft_qwen_review_and_revisions"


def evaluate(data, cache, *, journal=None, published=None):
    current, _, _, _ = data
    item = next(
        s
        for s in json.loads((HERE / "sources.json").read_bytes())
        if s["id"] == "bytes"
    )
    parent = read_pinned(cache, item, "parent")
    primary = json.loads((HERE / "results.json").read_bytes())
    locale = json.loads((HERE / "locale-results.json").read_bytes())
    if locale["initial_edit"] != PRIMARY:
        raise ValueError("incorrect final-stage study")
    mixed_last = next(
        a
        for a in locale["arms"]
        if a["model"] == JUDGE and a["treatment"] == "counts_only"
    )
    blocks = {b["root"]: b["arms"] for b in primary["blocks"] if b["task"] == "bytes"}
    cases, requests = {}, {}
    for policy, root, arm, final_model in [(m, m, "same_critic", m) for m in MODELS] + [
        (MIXED, WRITER, "peer_takes_over", JUDGE)
    ]:
        initial = blocks[root][arm]
        selected = blocks[root]["draft"] if initial["retained_draft"] else initial
        ident = selected["edit"]
        edit = primary["edits"][ident]
        if sha(encode(edit).encode()) != ident:
            raise ValueError("initial edit identity differs")
        source = apply(parent, edit)
        raw = selected["raw"]
        req = request(
            final_model,
            "counts_only",
            source,
            public_passed=raw["public"]["passed"],
            differential_passed=raw["hidden"]["passed"],
        )
        k = key(req)
        if policy == MIXED:
            if (k, source) != (mixed_last["request"], current):
                raise ValueError("mixed fourth request differs")
        else:
            requests[k] = req
        cases[policy] = (source, ident, initial["requests"], k)
    if len(requests) != 2:
        raise ValueError("unexpected control inventory")
    if journal is not None:
        if not journal.done.keys() <= requests.keys():
            raise ValueError("foreign native request")
        native = collect(journal, requests)
    out = {}
    for policy, (source, ident, first, key4) in cases.items():
        if policy == MIXED:
            last = {
                k: mixed_last[k]
                for k in (
                    "model",
                    "request",
                    "stop",
                    "edit",
                    "prompt_tokens",
                    "output_tokens",
                )
            }
        elif journal is None:
            last = published["paths"][policy]["last"]
        else:
            receipt = native[key4]
            last = {
                k: receipt[k]
                for k in ("model", "stop", "prompt_tokens", "output_tokens")
            }
            last.update(request=key4, edit=parse(receipt))
        if last["request"] != key4 or last["model"] != (
            JUDGE if policy == MIXED else policy
        ):
            raise ValueError("incorrect fourth request")
        raw = score(apply(source, last["edit"]), data)
        if policy == MIXED and raw != mixed_last["raw"]:
            raise ValueError("mixed grade differs")
        usage = [*(primary["usage"][k] for k in first), last]
        if len(usage) != 4:
            raise ValueError("incorrect read budget")
        out[policy] = {
            "starting_edit": ident,
            "reads": [*first, key4],
            "last": last,
            "raw": raw,
            "logical_prompt_tokens": sum(r["prompt_tokens"] for r in usage),
            "logical_output_tokens": sum(r["output_tokens"] for r in usage),
        }
    return {"new_native_calls": 2, "new_paid_cost_usd": 0, "paths": out}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay", "verify"))
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    data = setup(a.cache)
    if a.mode == "verify":
        saved = json.loads((HERE / "four-call-results.json").read_bytes())
        out = evaluate(data, a.cache, published=saved)
        if out != {k: v for k, v in saved.items() if k != "journal_sha256"}:
            raise ValueError("public regrade differs")
        out = {"checked_four_call_paths": len(out["paths"])}
    else:
        out = checked_run(
            data,
            a.cache / "four-calls.jsonl",
            a.mode,
            models=MODELS,
            evaluate=lambda inputs, j: evaluate(inputs, a.cache, journal=j),
        )
    print(json.dumps(out, sort_keys=True, indent=2))
