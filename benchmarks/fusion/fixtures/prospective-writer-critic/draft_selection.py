"""Replay two independently generated drafts, then critique and revise the public winner."""

import argparse
import json
from pathlib import Path

import run
from corpus import PUBLIC, callable_source, compact, score


def choose(public):
    # Qwen is listed first, so max also implements the registered exact tie-break.
    return max(
        ("qwen", "llama"),
        key=lambda name: (public[name]["executable"], public[name]["passed"]),
    )


def source(parent, blocks, edits, policy, stage):
    ident = blocks[policy][stage]
    edit = None if ident is None else edits[ident]
    if edit is not None and run.sha(run.encode(edit).encode()) != ident:
        raise ValueError("invalid edit identity")
    return run.apply(parent, edit)


def replay(cache, study):
    context = run.qualify(cache)
    rows = {}
    for task, ctx in context.items():
        blocks = study["cases"][task]
        parent = ctx["parent"]

        public = {}
        draft_ids = {}
        for family, model in [("qwen", run.JUDGE), ("llama", run.WRITER)]:
            row = blocks[family]
            draft_ids[family] = row["ids"][0]
            if draft_ids[family] != run.key(run.ask(model, [run.initial(task, ctx)])):
                raise ValueError("unexpected first message")
            public[family] = run.grade(
                callable_source(
                    task, source(parent, blocks, study["edits"], family, "draft")
                ),
                ctx["checks"]["public"],
            )
            if public[family]["total"] != len(PUBLIC[task]):
                raise ValueError("unexpected public check")
        if (blocks["mixed"]["ids"][0], blocks["mixed"]["draft"]) != (
            draft_ids["llama"],
            blocks["llama"]["draft"],
        ):
            raise ValueError("mixed and Llama drafts differ")
        who = choose(public)
        selected = "mixed" if who == "llama" else "qwen"
        prefix = [draft_ids["qwen"], draft_ids["llama"]]
        decisions = {
            "two_drafts": (
                prefix,
                source(parent, blocks, study["edits"], who, "draft"),
            ),
            "qwen_three": (
                blocks["qwen"]["ids"][:3],
                source(parent, blocks, study["edits"], "qwen", "revision"),
            ),
            "mixed_three": (
                blocks["mixed"]["ids"][:3],
                source(parent, blocks, study["edits"], "mixed", "revision"),
            ),
            "selected_four": (
                [*prefix, *blocks[selected]["ids"][1:3]],
                source(parent, blocks, study["edits"], selected, "revision"),
            ),
        }
        arms = {}
        for label, (ids, code) in decisions.items():
            usage = [study["usage"][k] for k in ids]
            sequence = {
                "two_drafts": [run.JUDGE, run.WRITER],
                "qwen_three": [run.JUDGE] * 3,
                "mixed_three": [run.WRITER, run.JUDGE, run.JUDGE],
                "selected_four": [run.JUDGE, run.WRITER, run.JUDGE, run.JUDGE],
            }[label]
            if len(set(ids)) != len(ids) or [v["model"] for v in usage] != sequence:
                raise ValueError("wrong model or number of logical reads")
            measured = score(task, code, ctx)
            arms[label] = {
                "requests": ids,
                "input_tokens": sum(r["prompt_tokens"] for r in usage),
                "output_tokens": sum(r["output_tokens"] for r in usage),
                "score": measured,
                "solved": run.complete(measured),
            }
        rows[task] = {
            "selected": who,
            "public": {f: compact(v) for f, v in public.items()},
            "arms": arms,
        }
    return {
        "primary_sha256": run.sha((run.HERE / "results.json").read_bytes()),
        "new_native_calls": 0,
        "cases": rows,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(
        json.dumps(
            replay(args.cache, json.loads((run.HERE / "results.json").read_bytes())),
            sort_keys=True,
            indent=2,
        )
    )
