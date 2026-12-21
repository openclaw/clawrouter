"""Retest one incomplete repair with a single disclosed upstream counterexample."""

import argparse
import json
from pathlib import Path

from checks import execute, grade, qualify
from pretty_bytes_suite import adapt, outcome
from study import (
    EDIT_FORMAT,
    MODELS,
    WRITER,
    apply,
    ask,
    checked_run,
    collect,
    encode,
    key,
    parse,
    sha,
)
from tasks import BRIEFS, HERE, PUBLIC, hidden, read_pinned
from verify import tap_suite

WITNESS = [999500, {"locale": "de"}]
PRIMARY = "6fbbc260ef83e9410174c70e6ae0b5d75f8fbbe38fb794db739b4f494c87f4d7"
TREATMENTS = ("counts_only", "counterexample")


def transfer():
    return [
        [
            sign * (radix + delta) * radix**power,
            {"binary": radix == 1024, "locale": locale},
        ]
        for locale in ("de-DE", "fr-FR", "es-ES", "it-IT")
        for radix in (1000, 1024)
        for sign in (-1, 1)
        for power in (2, 4)
        for delta in (-0.5001, -0.4999, 0.125)
    ]


def setup(cache):
    item = next(
        r
        for r in json.loads((HERE / "sources.json").read_bytes())
        if r["id"] == "bytes"
    )
    parent, fixed, suite = [
        read_pinned(cache, item, k) for k in ("parent", "fixed", "suite")
    ]
    primary = json.loads((HERE / "results.json").read_bytes())
    block = next(
        b for b in primary["blocks"] if (b["task"], b["root"]) == ("bytes", WRITER)
    )
    edit = primary["edits"][block["arms"]["peer_takes_over"]["edit"]]
    if sha(encode(edit).encode()) != PRIMARY:
        raise ValueError("starting patch differs")
    current = apply(parent, edit)
    if (execute(current, [WITNESS], "esm"), execute(fixed, [WITNESS], "esm")) != (
        [{"value": "1.000 kB"}],
        [{"value": "1 MB"}],
    ):
        raise ValueError("upstream mismatch did not reproduce")
    checks = qualify({"bytes": {"parent": parent, "fixed": fixed}})["bytes"]
    inputs = transfer()
    if len(set(map(encode, inputs))) != 96 or set(map(encode, inputs)) & set(
        map(encode, [*PUBLIC["bytes"], *hidden("bytes"), WITNESS])
    ):
        raise ValueError("transfer inputs overlap")
    expected = execute(fixed, inputs, "esm")
    if expected is None or any(not isinstance(v.get("value"), str) for v in expected):
        raise ValueError("transfer oracle did not return formatted quantities")
    checks["transfer"] = {"inputs": inputs, "expected": expected, "format": "esm"}
    suite = adapt(suite)
    gold = tap_suite(fixed, suite)
    if len(gold) != 19 or not all(gold.values()):
        raise ValueError("upstream reference failed")
    return current, checks, suite, gold


def score(code, data):
    _, checks, suite, gold = data
    return {
        **{
            group: {k: v for k, v in grade(code, check).items() if k != "first_failure"}
            for group, check in checks.items()
        },
        "upstream": outcome(tap_suite(code, suite), gold),
    }


def request(model, treatment, current, *, public_passed=3, differential_passed=47):
    if treatment not in TREATMENTS:
        raise ValueError("unexpected treatment")
    numbered = "\n".join(
        f"{i}: {line}" for i, line in enumerate(current.splitlines(), 1)
    )
    evidence = f"This candidate passed {public_passed}/3 public examples and {differential_passed}/47 differential checks."
    if treatment == "counterexample":
        evidence += ' One additional upstream call prettyBytes(999500, {locale: "de"}) returned "1.000 kB"; it should return "1 MB".'
    content = f"Review and revise this current JavaScript module. {BRIEFS['bytes']}\n{evidence}\nReturn edits against THIS numbered file. {EDIT_FORMAT}\n\n{numbered}"
    return ask(model, [{"role": "user", "content": content}])


def evaluate(data, journal):
    current = data[0]
    base = score(current, data)
    if (
        base["public"]["passed"],
        base["hidden"]["passed"],
        base["upstream"]["passed"],
    ) != (3, 47, 18) or base["transfer"]["passed"] == 96:
        raise ValueError("incorrect starting cohort")
    requests = [request(m, t, current) for m in MODELS for t in TREATMENTS]
    wanted = {key(r): r for r in requests}
    if len(wanted) != 4 or not journal.done.keys() <= wanted.keys():
        raise ValueError("unexpected native requests")
    native = collect(journal, wanted)
    entries = []
    for m in MODELS:
        for t in TREATMENTS:
            r = native[key(request(m, t, current))]
            edit = parse(r)
            entries.append(
                {
                    "model": m,
                    "treatment": t,
                    "edit": edit,
                    "request": r["key"],
                    "stop": r["stop"],
                    "prompt_tokens": r["prompt_tokens"],
                    "output_tokens": r["output_tokens"],
                    "raw": score(apply(current, edit), data),
                }
            )
    return {
        "initial_edit": PRIMARY,
        "baseline": base,
        "arms": entries,
        "new_native_calls": len(native),
        "new_paid_cost_usd": 0,
    }


def verify(data, result):
    current = data[0]
    if result["initial_edit"] != PRIMARY or result["baseline"] != score(current, data):
        raise ValueError("baseline differs")
    cohort = {(m, t) for m in MODELS for t in TREATMENTS}
    if result["new_native_calls"] != len(cohort) or len(result["arms"]) != len(cohort):
        raise ValueError("incomplete cohort")
    for arm in result["arms"]:
        m, t = arm["model"], arm["treatment"]
        cohort.remove((m, t))
        if arm["request"] != key(request(m, t, current)) or arm["raw"] != score(
            apply(current, arm["edit"]), data
        ):
            raise ValueError("repair grade or treatment differs")
    return {
        "verified": 4,
        "starting_upstream_passed": result["baseline"]["upstream"]["passed"],
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("qualify", "acquire", "replay", "verify"))
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    data = setup(a.cache)
    if a.mode == "qualify":
        result = score(data[0], data)
    elif a.mode == "verify":
        result = verify(data, json.loads((HERE / "locale-results.json").read_bytes()))
    else:
        result = checked_run(
            data, a.cache / "locale.jsonl", a.mode, evaluate=evaluate, models=MODELS
        )
    print(json.dumps(result, sort_keys=True, indent=2))
