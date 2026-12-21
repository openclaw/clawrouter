"""Compare two-call revisions with and without a native JavaScript syntax diagnostic."""

import argparse
import json
import os
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

from checks import execute, grade, qualify, same_json
from study import (
    HERE,
    MODELS,
    accept,
    apply,
    ask,
    checked_run,
    collect,
    encode,
    first_message,
    key,
    measure,
    parse,
    peer,
    revise_message,
    sha,
    solved,
    sources,
)
from tasks import read_pinned
from verify import summarize_suite, tap_suite

STRATEGIES = ("ordinary_revision", "writer_diagnostic", "peer_diagnostic")
# The primary report and original native calls are checked before using either.
PRIMARY_SHA = "cb84d3363ed283023671ba47fe177b512070a878776fbd0ca626581f0bdccde9"


def diagnostic(parent, edit, kind):
    candidate = apply(parent, edit)
    if candidate is None:
        return None
    node = shutil.which("node")
    if not node:
        raise FileNotFoundError("node")
    proc = subprocess.run(
        [node, "--input-type=" + kind, "--check", "-"],
        input=candidate.encode(),
        capture_output=True,
        env={"PATH": os.defpath, "NO_COLOR": "1"},
        check=False,
        timeout=8,
    )
    if proc.returncode == 0:
        return None
    stderr = proc.stderr.decode("utf-8", errors="replace")
    line = re.search(r"^\[stdin\]:(\d+)$", stderr, re.MULTILINE)
    error = re.search(r"^SyntaxError: (.+)$", stderr, re.MULTILINE)
    if not line or not error:
        raise ValueError("unrecognized native parser response")
    # Map the applied excerpt back to the numbered file the writer must edit.
    mapping = [(str(i), v) for i, v in enumerate(parent.splitlines(), 1)]
    for e in sorted(edit["edits"], key=lambda x: x["first"], reverse=True):
        first, last = e["first"], e["last"]
        mapping[first - 1 : last] = [
            (f"edit {first}-{last}", v) for v in e["replacement"].splitlines()
        ]
    if [text for _, text in mapping] != candidate.splitlines():
        raise ValueError("applied lines and diagnostic coordinates differ")
    n = int(line[1])
    if not 1 <= n <= len(mapping) + 1:
        raise ValueError("unmapped parser location")
    excerpt = [
        {"applied": i + 1, "origin": mapping[i][0], "text": mapping[i][1][:240]}
        for i in range(max(0, n - 3), min(len(mapping), n + 2))
    ]
    return {"message": error[1][:240], "applied_line": n, "excerpt": excerpt}


def prompt(public, info):
    message = revise_message(public, None)
    # Preserve the original revision request in full before adding parser evidence.
    return {
        **message,
        "content": message["content"]
        + "\nThe JavaScript parser rejected the applied draft. "
        "Origins in this excerpt refer to the original file or its replacement ranges.\n"
        + encode(info),
    }


def build(cache, primary, original):
    src = sources(cache)
    checks = qualify(src)
    calls = {}
    cases = []
    for block in primary["blocks"]:
        task, root = block["task"], block["root"]
        draft = block["arms"]["draft"]
        edit = primary["edits"].get(draft["edit"])
        old = src[task]["parent"]
        public = checks[task]["public"]
        first = first_message(task, old, public)
        saved = original[key(ask(root, [first]))]
        if draft["requests"] != [saved["key"]] or apply(old, parse(saved)) != apply(
            old, edit
        ):
            raise ValueError("original writer or applied edit differs")
        info = diagnostic(old, edit, "commonjs" if task == "ms" else "module")
        case = {"block": block, "info": info, "requests": {}}
        if info is not None:
            feedback = grade(apply(old, edit), public)
            messages = [
                first,
                {"role": "assistant", "content": saved["answer"]},
                prompt(feedback, info),
            ]
            for name, model in (
                ("writer_diagnostic", root),
                ("peer_diagnostic", peer(root)),
            ):
                req = ask(model, messages)
                k = key(req)
                calls[k] = req
                case["requests"][name] = k
        cases.append(case)
    if (
        len(cases) != 8
        or len(calls) != 12
        or sum(c["info"] is not None for c in cases) != 6
    ):
        raise ValueError("diagnostic cohort differs from preregistration")
    return (src, checks, cases, calls, primary)


def receipt_usage(receipt, draft, edit):
    return {
        **{
            k: receipt[k]
            for k in ("model", "stop", "prompt_tokens", "output_tokens", "elapsed_ns")
        },
        "native_ns": receipt.get("native_ns", {}),
        "draft_request": draft,
        "edit": edit,
    }


def check_usage(usage, root, draft_request, edit):
    if (usage["model"], usage["draft_request"], usage["edit"]) != (
        root,
        draft_request,
        edit,
    ):
        raise ValueError("diagnostic request belongs to another draft, model or edit")


def paired_assertions(before, after, checks):
    def verdicts(source, check):
        got = (
            execute(source, check["inputs"], check["format"])
            if source is not None
            else None
        )
        return (
            [False] * len(check["inputs"])
            if got is None
            else [same_json(x, y) for x, y in zip(got, check["expected"], strict=True)]
        )

    result = {}
    for group, check in checks.items():
        left = verdicts(before, check)
        right = left if before == after else verdicts(after, check)
        result[group] = {
            "gained": [
                i
                for i, (a, b) in enumerate(zip(left, right, strict=True))
                if b and not a
            ],
            "lost": [
                i
                for i, (a, b) in enumerate(zip(left, right, strict=True))
                if a and not b
            ],
        }
    return result


def selected_source(parent, patches, draft, picked):
    ident = draft["edit"] if picked["retained_draft"] else picked["edit"]
    return apply(parent, patches[ident]) if ident is not None else None


def evaluate(inputs, journal):
    src, checks, cases, calls, primary = inputs
    if not journal.done.keys() <= calls.keys():
        raise ValueError("foreign request in diagnostic journal")
    records = collect(journal, calls)
    patches = {}
    new_usage = {}
    blocks = []
    totals = {s: Counter() for s in STRATEGIES}
    for case in cases:
        b = case["block"]
        task, root = b["task"], b["root"]
        draft = b["arms"]["draft"]
        base = b["arms"]["evidence_only"]
        arms = {}
        for name in STRATEGIES:
            if name == "ordinary_revision" or case["info"] is None:
                picked = {
                    k: base[k]
                    for k in (
                        "edit",
                        "raw",
                        "retained_draft",
                        "solved",
                        "selected_hidden_passed",
                        "requests",
                    )
                }
                cost = [primary["usage"][k] for k in picked["requests"]]
            else:
                receipt = records[case["requests"][name]]
                edit = parse(receipt)
                source = apply(src[task]["parent"], edit)
                ident = None
                if source is not None:
                    ident = sha(encode(edit).encode())
                    patches[ident] = edit
                raw = measure(source, checks[task])
                keep = accept(draft["raw"], raw)
                selected = raw if keep else draft["raw"]
                picked = {
                    "edit": ident,
                    "raw": raw,
                    "retained_draft": not keep,
                    "solved": solved(selected),
                    "selected_hidden_passed": selected["hidden"]["passed"],
                    "requests": [draft["requests"][0], receipt["key"]],
                }
                cost = [primary["usage"][draft["requests"][0]], receipt]
                new_usage[receipt["key"]] = receipt_usage(
                    receipt, draft["requests"][0], ident
                )
            parent = src[task]["parent"]
            all_patches = {**primary["edits"], **patches}
            changes = paired_assertions(
                selected_source(parent, all_patches, draft, base),
                selected_source(parent, all_patches, draft, picked),
                checks[task],
            )
            picked["changed_vs_ordinary"] = changes
            arms[name] = picked
            totals[name].update(
                solved=picked["solved"],
                executable_revisions=picked["raw"]["public"]["executable"],
                passed_hidden=picked["selected_hidden_passed"],
                logical_reads=len(cost),
                prompt_tokens=sum(r["prompt_tokens"] for r in cost),
                output_tokens=sum(r["output_tokens"] for r in cost),
                rescued_vs_ordinary=picked["solved"] and not base["solved"],
                spoiled_vs_ordinary=base["solved"] and not picked["solved"],
            )
        blocks.append(
            {
                "task": task,
                "root": root,
                "parser_error": case["info"]["message"] if case["info"] else None,
                "arms": arms,
            }
        )
    return {
        "primary_sha256": PRIMARY_SHA,
        "new_native_calls": len(records),
        "totals": totals,
        "blocks": blocks,
        "edits": patches,
        "new_usage": new_usage,
    }


def verify(cache, primary, result):
    src = sources(cache)
    checks = qualify(src)
    suite_record = next(
        x
        for x in json.loads((HERE / "sources.json").read_bytes())
        if x["id"] == "camel"
    )
    suite = read_pinned(cache, suite_record, "suite")
    gold = tap_suite(src["camel"]["fixed"], suite)
    if len(gold) != 34 or not all(gold.values()):
        raise ValueError("upstream reference differs")
    primary_blocks = {(b["task"], b["root"]): b for b in primary["blocks"]}
    observed = [(b["task"], b["root"]) for b in result["blocks"]]
    if (
        result["primary_sha256"] != PRIMARY_SHA
        or len(observed) != 8
        or set(observed) != primary_blocks.keys()
        or len(result["new_usage"]) != result["new_native_calls"]
        or result["new_native_calls"] != 12
        or result["original_journal_sha256"] != primary["original_journal_sha256"]
    ):
        raise ValueError("result cohort or acquisition differs")
    patches = {**primary["edits"], **result["edits"]}
    used_requests = set()
    totals = {s: Counter() for s in STRATEGIES}
    used = {}
    official = {}
    for b in result["blocks"]:
        task, root = b["task"], b["root"]
        old = primary_blocks[task, root]
        draft = old["arms"]["draft"]
        if set(b["arms"]) != set(STRATEGIES):
            raise ValueError("missing strategy")
        base = old["arms"]["evidence_only"]
        info = diagnostic(
            src[task]["parent"],
            patches.get(draft["edit"]),
            "commonjs" if task == "ms" else "module",
        )
        if b["parser_error"] != (info["message"] if info else None):
            raise ValueError("native parser outcome differs")
        for arm, picked in b["arms"].items():
            first, last = picked["requests"]
            if first != draft["requests"][0]:
                raise ValueError("initial request differs")
            if arm == "ordinary_revision" or info is None:
                if any(
                    base[k] != v
                    for k, v in picked.items()
                    if k != "changed_vs_ordinary"
                ):
                    raise ValueError("ordinary revision differs")
                final_usage = primary["usage"][last]
            else:
                final_usage = result["new_usage"][last]
                check_usage(
                    final_usage,
                    root if arm == "writer_diagnostic" else peer(root),
                    first,
                    picked["edit"],
                )
                used_requests.add(last)
            reads = [primary["usage"][first], final_usage]
            edit = patches.get(picked["edit"])
            source = apply(src[task]["parent"], edit)
            if (
                picked["edit"] is not None
                and sha(encode(edit).encode()) != picked["edit"]
            ):
                raise ValueError("unknown repair artifact")
            changes = paired_assertions(
                selected_source(src[task]["parent"], patches, draft, base),
                selected_source(src[task]["parent"], patches, draft, picked),
                checks[task],
            )
            if picked["changed_vs_ordinary"] != changes:
                raise ValueError("per-input changes differ")
            raw = measure(source, checks[task])
            fallback = not accept(draft["raw"], raw)
            selected = draft["raw"] if fallback else raw
            if (
                picked["raw"] != raw
                or picked["solved"] != solved(selected)
                or picked["retained_draft"] != fallback
                or picked["selected_hidden_passed"] != selected["hidden"]["passed"]
            ):
                raise ValueError("regrade differs")
            totals[arm].update(
                solved=solved(selected),
                executable_revisions=raw["public"]["executable"],
                passed_hidden=selected["hidden"]["passed"],
                logical_reads=len(reads),
                prompt_tokens=sum(r["prompt_tokens"] for r in reads),
                output_tokens=sum(r["output_tokens"] for r in reads),
                rescued_vs_ordinary=solved(selected) and not base["solved"],
                spoiled_vs_ordinary=base["solved"] and not solved(selected),
            )
            if task == "camel":
                ident = draft["edit"] if fallback else picked["edit"]
                if ident not in used:
                    used[ident] = summarize_suite(
                        tap_suite(
                            apply(src[task]["parent"], patches.get(ident)), suite
                        ),
                        gold,
                    )
                official.setdefault(root, {})[arm] = used[ident]
    if used_requests != result["new_usage"].keys() or totals != result["totals"]:
        raise ValueError("request coverage or totals differ")
    return {"regraded_blocks": len(result["blocks"]), "camelcase_upstream": official}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay", "verify"))
    p.add_argument("cache", type=Path)
    p.add_argument("--primary", type=Path, default=HERE / "results.json")
    p.add_argument("--result", type=Path, default=HERE / "parser-results.json")
    args = p.parse_args()
    raw = args.primary.read_bytes()
    if sha(raw) != PRIMARY_SHA:
        raise ValueError("incorrect primary study")
    primary = json.loads(raw)
    if args.mode == "verify":
        out = verify(args.cache, primary, json.loads(args.result.read_bytes()))
    else:

        def from_original(_, journal):
            data = build(args.cache, primary, journal.done)
            result = checked_run(
                data,
                args.cache / "parser.jsonl",
                args.mode,
                evaluate=evaluate,
                models=MODELS,
            )
            result["diagnostic_journal_sha256"] = result.pop("journal_sha256")
            return result

        out = checked_run(
            None,
            args.cache / "calls.jsonl",
            "replay",
            primary["original_journal_sha256"],
            evaluate=from_original,
            models=MODELS,
        )
        out["original_journal_sha256"] = out.pop("journal_sha256")
        out["node"] = subprocess.check_output(["node", "--version"], text=True).strip()
    print(json.dumps(out, sort_keys=True, indent=2, ensure_ascii=False))
