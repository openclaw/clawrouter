"""Pair two terminal text prefixes with a fixed Qwen whole-file editor."""

import argparse
import json
from pathlib import Path

import run
import whole_file as whole
from corpus import HERE, score
from shifted_inputs import scored, supplemental_check

NOTE = "[The planner reached its token limit. Its advice may be incomplete.]\n"


def editor_request(task, ctx, text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("missing partial advice")
    return whole.make_request(task, ctx, "qwen", advice=NOTE + text)


def collect(cache, mode):
    ctxs = run.qualify(cache)
    first = {
        (task, family, intent): whole.make_request(
            task, ctx, family, plan=intent == "plan"
        )
        for task, ctx in ctxs.items()
        for family in whole.FAMILIES
        for intent in ("plan", "direct")
    }
    receipts, initial_seals = whole.initial_stage(cache, "replay", first)
    editor_requests = {}
    for task, ctx in ctxs.items():
        for family in whole.FAMILIES:
            plan = receipts[task, family, "plan"]
            if (
                plan["stop"] != "length"
                or plan["message_role"] != "assistant"
                or not plan["projection"]["answer_only"]
            ):
                raise ValueError(
                    "the registered truncated planner response is unavailable"
                )
            editor_requests[task, family] = editor_request(task, ctx, plan["answer"])
    edits, seal = whole.stage(cache, mode, "whole-file-bounded-qwen", editor_requests)
    cases = {}
    for (task, family), edit in edits.items():
        plan = receipts[task, family, "plan"]
        code = whole.module_text(edit)
        cases.setdefault(task, {})[family] = {
            "plan": plan["answer"],
            "planner_request": plan["key"],
            "editor_request": edit["key"],
            "delta": whole.changes(ctxs[task]["parent"], code),
            "source_sha256": run.sha(code.encode()) if code is not None else None,
            "editor": {
                k: edit[k]
                for k in (
                    "model",
                    "stop",
                    "prompt_tokens",
                    "output_tokens",
                    "elapsed_ns",
                )
            },
        }
    return {
        "models": run.PINS,
        "planner_seals": initial_seals,
        "editor_seal": seal,
        "cases": cases,
    }


def evaluate(cache, primary, study):
    ctxs = run.qualify(cache)
    if (
        study["models"] != run.PINS
        or study["planner_seals"] != primary["seals"][:-1]
        or set(study["cases"]) != set(ctxs)
    ):
        raise ValueError("source study or tasks changed")
    items = {r["id"]: r for r in json.loads((HERE / "sources.json").read_bytes())}
    tasks = {}
    for task, ctx in ctxs.items():
        if set(study["cases"][task]) != whole.FAMILIES.keys():
            raise ValueError("missing planner")
        extra = supplemental_check(cache, items[task], ctx)
        rows = {}
        for family, row in study["cases"][task].items():
            pid = run.key(whole.make_request(task, ctx, family, plan=True))
            p = primary["usage"][pid]
            if (
                pid != row["planner_request"]
                or p["model"] != whole.FAMILIES[family]
                or p["stop"] != "length"
                or p["answer_sha256"] != run.sha(row["plan"].encode())
            ):
                raise ValueError("wrong planner text or request")
            eid = run.key(editor_request(task, ctx, row["plan"]))
            if eid != row["editor_request"] or row["editor"]["model"] != run.JUDGE:
                raise ValueError("wrong editor or plan handoff")
            code = whole.materialize(ctx["parent"], row["delta"])
            digest = None if code is None else run.sha(code.encode())
            if digest != row["source_sha256"] or (
                code is not None and row["editor"]["stop"] != "stop"
            ):
                raise ValueError("invalid output")
            metrics = score(task, code, ctx)
            rows[family] = {
                "solved": run.complete(metrics),
                "score": metrics,
                "supplemental": scored(task, code, extra),
                "logical_tokens": {
                    k: p[k] + row["editor"][k]
                    for k in ("prompt_tokens", "output_tokens")
                },
            }
        tasks[task] = rows
    return tasks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["acquire", "replay", "verify"])
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    if args.mode == "verify":
        result = evaluate(
            args.cache,
            json.loads((HERE / "whole-file-results.json").read_bytes()),
            json.loads((HERE / "bounded-advice-results.json").read_bytes()),
        )
    else:
        result = collect(args.cache, args.mode)
    print(json.dumps(result, indent=2, sort_keys=True))
