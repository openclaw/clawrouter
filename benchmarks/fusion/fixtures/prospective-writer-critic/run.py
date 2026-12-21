"""Run or replay the prospectively registered three-policy maintenance benchmark."""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "large-writer-critic"))
from checks import execute, grade, same_json
from study import (
    EDIT_FORMAT,
    JUDGE,
    MODELS,
    PINS,
    WRITER,
    advice_text,
    apply,
    ask,
    checked_run,
    collect,
    critic_message,
    encode,
    key,
    parse,
    revise_message,
    sha,
)

from corpus import BRIEFS, HERE, PUBLIC, callable_source, qualify, score

PATHS = {"mixed": (WRITER, JUDGE), "qwen": (JUDGE, JUDGE), "llama": (WRITER, WRITER)}
STAGES = ("draft", "critic", "revision", "final")
REGISTRATION = ("PROTOCOL.md", "sources.json", "corpus.py", "run.py")


def numbered(source):
    return "\n".join(f"{i}: {line}" for i, line in enumerate(source.splitlines(), 1))


def initial(name, ctx):
    example = encode(
        {"args": PUBLIC[name][0], "expected": ctx["checks"]["public"]["expected"][0]}
    )
    return {
        "role": "user",
        "content": f"Repair this JavaScript module. {BRIEFS[name]}\nExample call: {example}\n{EDIT_FORMAT}\n\n{numbered(ctx['parent'])}",
    }


def last_request(model, name, current, public, feedback):
    counts = f"This candidate passed {public['passed']}/{public['total']} public examples and {feedback['passed']}/{feedback['total']} differential checks."
    return ask(
        model,
        [
            {
                "role": "user",
                "content": f"Review and revise this current JavaScript module. {BRIEFS[name]}\n{counts}\nReturn edits against THIS numbered file. {EDIT_FORMAT}\n\n{numbered(current)}",
            }
        ],
    )


def starting_file(parent, draft, revision, name, check):
    draft_source = apply(parent, draft)
    proposed = apply(parent, revision)
    old = grade(callable_source(name, draft_source), check)
    new = grade(callable_source(name, proposed), check)
    if new["executable"] and new["passed"] >= old["passed"]:
        return "revision", proposed
    if draft_source is not None:
        return "draft", draft_source
    return "parent", parent


def verdicts(name, source, check):
    rows = (
        execute(callable_source(name, source), check["inputs"], "esm")
        if source is not None
        else None
    )
    if rows is None:
        return None
    return [
        same_json(actual, expected)
        for actual, expected in zip(rows, check["expected"], strict=True)
    ]


def guard(name, current, final, checks):
    for group in ("public", "feedback"):
        after = verdicts(name, final, checks[group])
        if after is None:
            return False
        before = verdicts(name, current, checks[group])
        if before is not None and any(
            a and not b for a, b in zip(before, after, strict=True)
        ):
            return False
    return True


def complete(metrics):
    return metrics["upstream"]["complete"] and all(
        v["passed"] == v["total"] for v in metrics.values()
    )


def stage(cache, mode, label, requests):
    wanted = {key(req): req for req in requests.values()}

    def acquire(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign request in " + label)
        return {"receipts": collect(journal, items)}

    got = checked_run(
        wanted, cache / (label + ".jsonl"), mode, evaluate=acquire, models=MODELS
    )
    return {i: got["receipts"][key(req)] for i, req in requests.items()}, got[
        "journal_sha256"
    ]


def run(context, cache, mode):
    req = {}
    blocks = {}
    seals = {}
    usage = {}
    edits = {}
    for name, ctx in context.items():
        msg = initial(name, ctx)
        for path, (writer, reviewer) in PATHS.items():
            i = (name, path)
            blocks[i] = {"initial": msg, "ids": []}
            req[i] = ask(writer, [msg])
    for step in STAGES:
        got, seals[step] = stage(cache, mode, step, req)
        req = {}
        for (name, path), r in got.items():
            b = blocks[name, path]
            ctx = context[name]
            parent = ctx["parent"]
            checks = ctx["checks"]
            public = checks["public"]
            _, reviewer = PATHS[path]
            b["ids"].append(r["key"])
            usage[r["key"]] = {
                k: r[k]
                for k in (
                    "model",
                    "stop",
                    "prompt_tokens",
                    "output_tokens",
                    "elapsed_ns",
                )
            }
            edit = None if step == "critic" else parse(r)
            if step != "critic":
                base = b["current"] if step == "final" else parent
                ident = None
                if apply(base, edit) is not None:
                    ident = sha(encode(edit).encode())
                    edits[ident] = edit
                b[step] = ident
            if step == "draft":
                b["history"] = [
                    b["initial"],
                    {"role": "assistant", "content": r["answer"]},
                ]
                b["public"] = grade(callable_source(name, apply(parent, edit)), public)
                req[name, path] = ask(
                    reviewer, [*b["history"], critic_message(b["public"])], critic=True
                )
            elif step == "critic":
                req[name, path] = ask(
                    reviewer,
                    [*b["history"], revise_message(b["public"], advice_text(r))],
                )
            elif step == "revision":
                b["selected"], b["current"] = starting_file(
                    parent, edits.get(b["draft"]), edit, name, public
                )
                candidate = callable_source(name, b["current"])
                req[name, path] = last_request(
                    reviewer,
                    name,
                    b["current"],
                    grade(candidate, public),
                    grade(candidate, checks["feedback"]),
                )
    result = {
        "models": PINS,
        "journal_sha256": seals,
        "registration_sha256": {f: sha((HERE / f).read_bytes()) for f in REGISTRATION},
        "usage": usage,
        "edits": edits,
        "cases": {},
        "distinct_calls": len(usage),
        "new_paid_inference_usd": 0,
    }
    for (name, path), b in blocks.items():
        result["cases"].setdefault(name, {})[path] = {
            k: b[k] for k in ("ids", "draft", "revision", "selected", "final")
        }
    return result


def regrade(context, result):
    if (
        result["models"] != PINS
        or set(result["cases"]) != context.keys()
        or set(result["journal_sha256"]) != set(STAGES)
    ):
        raise ValueError("unregistered models, stage or task")
    edits = result["edits"]
    usage = result["usage"]
    seen = set()
    paths = {}
    used_edits = set()
    for ident, obj in edits.items():
        if sha(encode(obj).encode()) != ident:
            raise ValueError("invalid edit digest")
    for name, ctx in context.items():
        if set(result["cases"][name]) != set(PATHS):
            raise ValueError("missing policy")
        paths[name] = {}
        for path, (writer, reviewer) in PATHS.items():
            r = result["cases"][name][path]
            ids = r["ids"]
            seen.update(ids)
            if [usage[k]["model"] for k in ids] != [
                writer,
                reviewer,
                reviewer,
                reviewer,
            ]:
                raise ValueError("wrong logical model sequence")
            if ids[0] != key(ask(writer, [initial(name, ctx)])):
                raise ValueError("wrong draft request")
            for field in ("draft", "revision", "final"):
                if r[field] is not None:
                    if r[field] not in edits:
                        raise ValueError("missing edit")
                    used_edits.add(r[field])
            checks = ctx["checks"]
            origin, current = starting_file(
                ctx["parent"],
                edits.get(r["draft"]),
                edits.get(r["revision"]),
                name,
                checks["public"],
            )
            if r["selected"] != origin:
                raise ValueError("third-stage selection differs")
            source = callable_source(name, current)
            last = last_request(
                reviewer,
                name,
                current,
                grade(source, checks["public"]),
                grade(source, checks["feedback"]),
            )
            if ids[3] != key(last):
                raise ValueError("wrong final request")
            final = apply(current, edits.get(r["final"]))
            prior = score(name, current, ctx)
            raw = score(name, final, ctx)
            accepted = guard(name, current, final, checks)
            guarded = raw if accepted else prior
            paths[name][path] = {
                "selected_before_final": origin,
                "before_final": prior,
                "raw": raw,
                "guard_accepts": accepted,
                "guarded": guarded,
                "raw_solved": complete(raw),
                "guarded_solved": complete(guarded),
                "logical_reads": len(ids),
                "input_tokens": sum(usage[k]["prompt_tokens"] for k in ids),
                "output_tokens": sum(usage[k]["output_tokens"] for k in ids),
            }
    if (
        seen != usage.keys()
        or len(seen) != result["distinct_calls"]
        or len(seen) > 33
        or used_edits != edits.keys()
    ):
        raise ValueError("request or edit coverage differs")
    return {
        "parents": {k: v["parent_score"] for k, v in context.items()},
        "paths": paths,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("qualify", "fetch", "acquire", "replay", "verify"))
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    ctx = qualify(a.cache, a.mode == "fetch")
    if a.mode in ("fetch", "qualify"):
        out = {k: v["parent_score"] for k, v in ctx.items()}
    elif a.mode == "verify":
        out = regrade(ctx, json.loads((HERE / "results.json").read_bytes()))
    else:
        out = run(ctx, a.cache, a.mode)
    print(json.dumps(out, indent=2, sort_keys=True, ensure_ascii=False))
