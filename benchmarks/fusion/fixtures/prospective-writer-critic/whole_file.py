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


TIMEOUT_JOURNAL = "eeb1955717ab0d990dd8ed4ccbc1ad1d8fcc63514d66564406c3ef6e9aa174ba"
TIMEOUT_REQUEST = "3c0c892b5b43244f1636819f3a0cb7819ff7035de68157a40b625d495d5ef107"


def stage(cache, mode, name, requests):
    from study import native_projection

    wanted = {run.key(r): r for r in requests.values()}

    def acquire(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign whole-file request")
        return {
            "receipts": {
                k: journal.ask(req, project=native_projection, timeout_seconds=600)
                for model in run.MODELS
                for k, req in sorted(items.items())
                if req["model"] == model
            }
        }

    data = run.checked_run(
        wanted, cache / (name + ".jsonl"), mode, evaluate=acquire, models=run.MODELS
    )
    return {i: data["receipts"][run.key(r)] for i, r in requests.items()}, data[
        "journal_sha256"
    ]


def initial_stage(cache, mode, requests):
    from local_receipts import validate_receipt

    path = cache / "whole-file-initial.jsonl"
    original = run.sha(path.read_bytes()) if path.is_file() else None
    resumed = any(
        (cache / name).exists()
        for name in ("whole-file-resume.jsonl", "whole-file-resume.jsonl.sha256")
    )
    downstream = any(
        (cache / name).exists()
        for name in ("whole-file-planned.jsonl", "whole-file-planned.jsonl.sha256")
    )
    if (resumed and original != TIMEOUT_JOURNAL) or (downstream and original is None):
        raise ValueError("prior acquisition exists without its original journal")
    if original != TIMEOUT_JOURNAL:
        receipts, seal = stage(cache, mode, "whole-file-initial", requests)
        return receipts, [seal]

    # Preserve the timed-out request and its original journal. Only requests
    # that never started are eligible for the continuation acquisition.
    by_id = {run.key(req): key for key, req in requests.items()}
    started, receipts = set(), {}
    for entry in map(json.loads, path.read_bytes().splitlines()):
        ident = entry["key"]
        key = by_id[ident]
        if entry["model"] != requests[key]["model"]:
            raise ValueError("unexpected model in partial journal")
        if entry["event"] == "start" and ident not in started:
            started.add(ident)
        elif entry["event"] == "finish" and ident in started and key not in receipts:
            validate_receipt(entry)
            receipts[key] = entry
        else:
            raise ValueError("unexpected partial journal event")
    if started - {run.key(requests[k]) for k in receipts} != {TIMEOUT_REQUEST}:
        raise ValueError("unidentified missing receipt")
    key = by_id[TIMEOUT_REQUEST]
    receipts[key] = {
        "key": TIMEOUT_REQUEST,
        "model": requests[key]["model"],
        "stop": "transport_timeout",
        "elapsed_ns": None,
        "prompt_tokens": None,
        "output_tokens": None,
        "answer": "",
        "message_role": None,
        "projection": {"answer_only": False},
    }
    remaining = {k: req for k, req in requests.items() if run.key(req) not in started}
    extra, seal = stage(cache, mode, "whole-file-resume", remaining)
    return {**receipts, **extra}, [TIMEOUT_JOURNAL, seal]


def measured_sum(receipts, field):
    return (
        None
        if any(r[field] is None for r in receipts)
        else sum(r[field] for r in receipts)
    )


def generate(cache, mode):
    ctxs = run.qualify(cache)
    initial = {
        (task, family, intent): make_request(task, ctx, family, plan=intent == "plan")
        for task, ctx in ctxs.items()
        for family in FAMILIES
        for intent in ("plan", "direct")
    }
    first, initial_seals = initial_stage(cache, mode, initial)
    planned = {}
    for task, ctx in ctxs.items():
        for planner in FAMILIES:
            advice = answer(first[task, planner, "plan"]) or "(no complete plan)"
            for editor in FAMILIES:
                planned[task, planner, editor] = make_request(
                    task, ctx, editor, advice=advice
                )
    second, seal2 = stage(cache, mode, "whole-file-planned", planned)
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
            usage[receipt["key"]]["answer_sha256"] = run.sha(receipt["answer"].encode())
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
    return {
        "models": run.PINS,
        "seals": [*initial_seals, seal2],
        "usage": usage,
        "cases": cases,
    }


def regrade(cache, study):
    contexts = run.qualify(cache)
    arms = {
        ("direct-" + e if p is None else p + "-to-" + e): (p, e)
        for p in (None, *FAMILIES)
        for e in FAMILIES
    }
    if study["models"] != run.PINS or set(contexts) != set(study["cases"]):
        raise ValueError("unregistered models or repositories")
    if (
        len(study["seals"]) != 2
        and not (len(study["seals"]) == 3 and study["seals"][0] == TIMEOUT_JOURNAL)
    ) or any(not re.fullmatch("[a-f0-9]{64}", seal) for seal in study["seals"]):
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
                "serial_request_ns": measured_sum(receipts, "elapsed_ns"),
                "input_tokens": measured_sum(receipts, "prompt_tokens"),
                "output_tokens": measured_sum(receipts, "output_tokens"),
            }
        metrics[task] = paths
    if used != study["usage"].keys():
        raise ValueError("unused receipt")
    return metrics


def supplemental(cache, study):
    from shifted_inputs import scored, supplemental_check

    ctxs = run.qualify(cache)
    out = {}
    for item in json.loads((HERE / "sources.json").read_bytes()):
        task = item["id"]
        ctx = ctxs[task]
        check = supplemental_check(cache, item, ctx)
        out[task] = {}
        for arm, row in study["cases"][task].items():
            code = materialize(ctx["parent"], row["delta"])
            if row["source_sha256"] != (
                run.sha(code.encode()) if code is not None else None
            ):
                raise ValueError("source hash differs")
            out[task][arm] = scored(task, code, check)
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay", "verify", "supplemental"])
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    if args.mode in ("verify", "supplemental"):
        study = json.loads((HERE / "whole-file-results.json").read_bytes())
        evaluate = regrade if args.mode == "verify" else supplemental
        result = evaluate(args.cache, study)
    else:
        result = generate(args.cache, args.mode)
    print(json.dumps(result, sort_keys=True, indent=2))
