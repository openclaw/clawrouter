"""Run a public-check cascade with crossed and same-family whole-file retries."""

import argparse
import json
from pathlib import Path

import run
import whole_file as whole
from corpus import HERE, score


def second_request(task, ctx, family):
    req = whole.make_request(task, ctx, family)
    req["options"].update(temperature=0.35, seed=113)
    return req


def collect(cache, mode):
    contexts = run.qualify(cache)
    requests = {
        (t, f): second_request(t, c, f)
        for t, c in contexts.items()
        for f in whole.FAMILIES
    }
    receipts, seal = whole.stage(cache, mode, "whole-file-second", requests)
    draws = {}
    for (task, family), r in receipts.items():
        code = whole.module_text(r)
        draws.setdefault(task, {})[family] = {
            "request": r["key"],
            "source_sha256": None if code is None else run.sha(code.encode()),
            "delta": whole.changes(contexts[task]["parent"], code),
            **{k: r[k] for k in ("model", "stop", "prompt_tokens", "output_tokens")},
        }
    return {"models": run.PINS, "seal": seal, "draws": draws}


def improves(current, proposal):
    if proposal is None:
        return False
    if len(proposal) != len(current):
        raise ValueError("different public check identities")
    return all(
        not old or new for old, new in zip(current, proposal, strict=True)
    ) and sum(proposal) > sum(current)


def select(parent, first, second=None):
    kept = "parent"
    evidence = parent
    if improves(evidence, first):
        kept, evidence = "first", first
    needs_second = not all(evidence)
    if needs_second and improves(evidence, second):
        kept = "second"
    return kept, needs_second


def artifact(original, row, digest, stop):
    code = whole.materialize(original, row["delta"])
    if digest != (None if code is None else run.sha(code.encode())) or (
        code is not None and stop != "stop"
    ):
        raise ValueError("artifact is unbound or incomplete")
    return code


def evaluate(cache, first_study, second_study):
    contexts = run.qualify(cache)
    if (
        first_study["models"] != run.PINS
        or second_study["models"] != run.PINS
        or set(second_study["draws"]) != set(contexts)
    ):
        raise ValueError("unregistered input")
    tasks = {}
    for task, ctx in contexts.items():
        parent = ctx["parent"]
        source = {"parent": parent}
        receipts = {}
        if set(second_study["draws"][task]) != whole.FAMILIES.keys():
            raise ValueError("missing second family")
        for fam, model in whole.FAMILIES.items():
            first = first_study["cases"][task]["direct-" + fam]
            one = run.key(whole.make_request(task, ctx, fam))
            prior = first_study["usage"][one]
            if (
                first["requests"] != [one]
                or first["source_sha256"] != prior["source_sha256"]
                or prior["model"] != model
            ):
                raise ValueError("wrong direct control")
            source["first-" + fam] = artifact(
                parent, first, prior["source_sha256"], prior["stop"]
            )
            receipts["first-" + fam] = (one, prior)
            draw = second_study["draws"][task][fam]
            two = run.key(second_request(task, ctx, fam))
            if draw["request"] != two or draw["model"] != model:
                raise ValueError("wrong stochastic control")
            source["second-" + fam] = artifact(
                parent, draw, draw["source_sha256"], draw["stop"]
            )
            receipts["second-" + fam] = (two, draw)

        public = {
            name: run.verdicts(task, code, ctx["checks"]["public"])
            for name, code in source.items()
        }
        if not public["parent"] or all(public["parent"]):
            raise ValueError("parent lacks a distinguishing public check")

        # Freeze all choices before invoking the held-out or upstream grader.
        choices = {}
        for first in whole.FAMILIES:
            a = "first-" + first
            for second in (None, *whole.FAMILIES):
                b = "second-" + second if second is not None else None
                picked, needed = select(
                    public["parent"], public[a], public[b] if b else None
                )
                selected = {"first": a, "second": b, "parent": "parent"}[picked]
                read = [a, b] if b and needed else [a]
                arm = (
                    first + "-then-" + second if second is not None else "only-" + first
                )
                choices[arm] = (selected, read, [a, b] if b else [a])

        metrics = {name: score(task, code, ctx) for name, code in source.items()}
        arms = {}
        for arm, (selected, read, potential) in choices.items():
            arms[arm] = {
                "selected": selected,
                "requests": [receipts[k][0] for k in read],
                "input_tokens": whole.measured_sum(
                    [receipts[k][1] for k in read], "prompt_tokens"
                ),
                "output_tokens": whole.measured_sum(
                    [receipts[k][1] for k in read], "output_tokens"
                ),
                "solved": run.complete(metrics[selected]),
                "potential_solve": any(run.complete(metrics[k]) for k in potential),
            }
        tasks[task] = {
            "public_verdicts": public,
            "candidate_scores": metrics,
            "policies": arms,
        }
    return tasks


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay", "verify"])
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    if args.mode == "verify":
        out = evaluate(
            args.cache,
            json.loads((HERE / "whole-file-results.json").read_bytes()),
            json.loads((HERE / "second-draws.json").read_bytes()),
        )
    else:
        out = collect(args.cache, args.mode)
    print(json.dumps(out, indent=2, sort_keys=True))
