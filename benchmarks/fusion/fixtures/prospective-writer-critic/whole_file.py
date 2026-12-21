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
        r"\s*```(?:javascript|js|mjs)?[ \t]*\r?\n(.*?)\r?\n```\s*",
        text,
        re.IGNORECASE | re.DOTALL,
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
        r["key"]: {
            k: r[k]
            for k in ("model", "prompt_tokens", "output_tokens", "elapsed_ns", "stop")
        }
        for r in [*first.values(), *second.values()]
    }
    for (task, family, intent), receipt in first.items():
        if intent == "plan":
            usage[receipt["key"]]["advice"] = answer(receipt)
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
                usage[r["key"]]["source_sha256"] = (
                    run.sha(code.encode()) if code is not None else None
                )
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
    arms = {
        ("direct-" + e if p is None else p + "-to-" + e): (p, e)
        for p in (None, *FAMILIES)
        for e in FAMILIES
    }
    if study["models"] != run.PINS or set(contexts) != set(study["cases"]):
        raise ValueError("unregistered models or repositories")
    if len(study["seals"]) != 2 or any(
        not re.fullmatch("[a-f0-9]{64}", seal) for seal in study["seals"]
    ):
        raise ValueError("invalid journal seals")
    metrics = {}
    used = set()
    for task, ctx in contexts.items():
        paths = {}
        if set(study["cases"][task]) != set(arms):
            raise ValueError("missing or unexpected arm")
        for arm, (planner, editor) in arms.items():
            row = study["cases"][task][arm]
            ids = []
            advice = None
            if planner is not None:
                plan_id = run.key(make_request(task, ctx, planner, plan=True))
                advice_row = study["usage"][plan_id]
                advice = advice_row["advice"]
                if advice_row["model"] != FAMILIES[planner] or (
                    advice is not None
                    and (
                        not isinstance(advice, str)
                        or not advice.strip()
                        or advice_row["stop"] != "stop"
                    )
                ):
                    raise ValueError("invalid planner receipt")
                ids.append(plan_id)
                advice = advice or "(no complete plan)"
            edit_id = run.key(make_request(task, ctx, editor, advice=advice))
            ids.append(edit_id)
            if (
                ids != row["requests"]
                or study["usage"][edit_id]["model"] != FAMILIES[editor]
            ):
                raise ValueError("wrong request sequence")
            used.update(ids)
            code = materialize(ctx["parent"], row["delta"])
            digest = None if code is None else run.sha(code.encode())
            if (
                row["source_sha256"] != digest
                or study["usage"][edit_id]["source_sha256"] != digest
            ):
                raise ValueError("artifact hash differs")
            if code is not None and study["usage"][edit_id]["stop"] != "stop":
                raise ValueError("incomplete module used")
            scored = score(task, code, ctx)
            receipts = [study["usage"][i] for i in row["requests"]]
            paths[arm] = {
                "score": scored,
                "solved": run.complete(scored),
                "changed": code is not None and code != ctx["parent"],
                "serial_request_ns": sum(r["elapsed_ns"] for r in receipts),
                "input_tokens": sum(r["prompt_tokens"] for r in receipts),
                "output_tokens": sum(r["output_tokens"] for r in receipts),
            }
        metrics[task] = paths
    if used != study["usage"].keys():
        raise ValueError("unused receipt")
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
