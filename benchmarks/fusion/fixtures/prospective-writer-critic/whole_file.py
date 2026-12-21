"""Compare both directions of architect/editor handoff to equal-family controls."""

import argparse
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

import run
from corpus import BRIEFS, HERE, PUBLIC, score

FAMILIES = {"llama": run.WRITER, "qwen": run.JUDGE}
PLAN = "Give a concise implementation plan for another engineer in plain text. Identify the exact semantic change and how to preserve existing behavior. Do not return the complete module."
EDIT = "Return the complete repaired JavaScript module, including all unchanged definitions and exports. Output only JavaScript, without prose or placeholders."


def make_request(task, ctx, family, *, plan=False, advice=None):
    example = {
        "args": PUBLIC[task][0],
        "expected": ctx["checks"]["public"]["expected"][0],
    }
    prompt = f"Repair this JavaScript module. {BRIEFS[task]}\nExample call: {run.encode(example)}\n"
    prompt += (PLAN if plan else EDIT) + "\n"
    if advice is not None:
        prompt += f"Proposed implementation plan:\n{advice}\n"
    prompt += "\nOriginal index.js:\n" + ctx["parent"]
    req = run.ask(FAMILIES[family], [{"role": "user", "content": prompt}])
    del req["format"]
    req["options"]["num_predict"] = 256 if plan else 2048
    return req


def answer(row):
    if (
        row["stop"] != "stop"
        or row["message_role"] != "assistant"
        or not row["projection"]["answer_only"]
    ):
        return None
    return row["answer"] if row["answer"].strip() else None


def module_text(receipt):
    text = answer(receipt)
    if text is None:
        return None
    wrapped = re.fullmatch(
        r"\s*```(?:javascript|js|mjs)?[ \t]*\r?\n(.*?)\r?\n```\s*", text, re.I | re.S
    )
    return wrapped[1] + "\n" if wrapped else text


def changes(parent, source):
    if source is None:
        return None
    left, right = (s.splitlines(keepends=True) for s in (parent, source))
    return [
        [i, j, "".join(right[a:b])]
        for tag, i, j, a, b in SequenceMatcher(
            None, left, right, autojunk=False
        ).get_opcodes()
        if tag != "equal"
    ]


def materialize(parent, patch):
    if patch is None:
        return None
    lines = parent.splitlines(keepends=True)
    previous = 0
    parts = []
    for start, end, fragment in patch:
        if (
            type(start) is not int
            or type(end) is not int
            or not previous <= start <= end <= len(lines)
            or not isinstance(fragment, str)
        ):
            raise ValueError("invalid source delta")
        parts.extend(("".join(lines[previous:start]), fragment))
        previous = end
    return "".join([*parts, *lines[previous:]])


def generate(cache, mode):
    ctxs = run.qualify(cache)
    initial = {
        (task, family, intent): make_request(task, ctx, family, plan=intent == "plan")
        for task, ctx in ctxs.items()
        for family in FAMILIES
        for intent in ("plan", "direct")
    }
    first, seal1 = run.stage(cache, mode, "whole-file-initial", initial)
    planned = {}
    for task, ctx in ctxs.items():
        for planner in FAMILIES:
            advice = answer(first[task, planner, "plan"]) or "(no complete plan)"
            for editor in FAMILIES:
                planned[task, planner, editor] = make_request(
                    task, ctx, editor, advice=advice
                )
    second, seal2 = run.stage(cache, mode, "whole-file-planned", planned)
    usage = {
        r["key"]: {k: r[k] for k in ("model", "prompt_tokens", "output_tokens", "stop")}
        for r in [*first.values(), *second.values()]
    }
    cases = {}
    for task, ctx in ctxs.items():
        paths = {}
        for editor in FAMILIES:
            for planner in (None, *FAMILIES):
                if planner is None:
                    r = first[task, editor, "direct"]
                    arm, ids = "direct-" + editor, [r["key"]]
                else:
                    r = second[task, planner, editor]
                    arm, ids = (
                        planner + "-to-" + editor,
                        [first[task, planner, "plan"]["key"], r["key"]],
                    )
                code = module_text(r)
                patch = changes(ctx["parent"], code)
                if materialize(ctx["parent"], patch) != code:
                    raise ValueError("source delta did not round trip")
                paths[arm] = {
                    "requests": ids,
                    "delta": patch,
                    "source_sha256": run.sha(code.encode())
                    if code is not None
                    else None,
                }
        cases[task] = paths
    return {"models": run.PINS, "seals": [seal1, seal2], "usage": usage, "cases": cases}


def regrade(cache, study):
    contexts = run.qualify(cache)
    metrics = {}
    for task, ctx in contexts.items():
        paths = {}
        for arm, row in study["cases"][task].items():
            code = materialize(ctx["parent"], row["delta"])
            if row["source_sha256"] != (
                None if code is None else run.sha(code.encode())
            ):
                raise ValueError("artifact hash differs")
            scored = score(task, code, ctx)
            receipts = [study["usage"][i] for i in row["requests"]]
            paths[arm] = {
                "score": scored,
                "solved": run.complete(scored),
                "changed": code is not None and code != ctx["parent"],
                "input_tokens": sum(r["prompt_tokens"] for r in receipts),
                "output_tokens": sum(r["output_tokens"] for r in receipts),
            }
        metrics[task] = paths
    return metrics


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay", "verify"])
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    result = (
        regrade(args.cache, json.loads((HERE / "whole-file-results.json").read_bytes()))
        if args.mode == "verify"
        else generate(args.cache, args.mode)
    )
    print(json.dumps(result, sort_keys=True, indent=2))
