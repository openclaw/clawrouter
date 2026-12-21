"""Regrade the public patch artifacts and run the untouched upstream camelcase suite."""

import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from checks import DENO_OPTIONS, limits, qualify
from study import ARMS, MODELS, accept, apply, encode, measure, peer, sha, solved
from tasks import HERE, read_pinned, sources


def tap_suite(source, suite):
    """Return named outcomes only for a completed upstream suite."""
    if source is None:
        return {}
    with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryFile() as output:
        folder = Path(directory)
        (folder / "test.js").write_text(suite)
        (folder / "index.js").write_text(source)
        try:
            proc = subprocess.run(
                [
                    shutil.which("deno") or "deno",
                    "test",
                    *DENO_OPTIONS,
                    "--reporter=tap",
                    str(folder / "test.js"),
                ],
                env={
                    "DENO_DIR": str(folder / "cache"),
                    "NO_COLOR": "1",
                    "DENO_NO_UPDATE_CHECK": "1",
                    "PATH": os.defpath,
                },
                stdout=output,
                stderr=subprocess.DEVNULL,
                timeout=8,
                check=False,
                preexec_fn=limits,
            )
        except subprocess.TimeoutExpired:
            return {}
        if output.tell() > 131072:
            return {}
        output.seek(0)
        text = output.read().decode("utf-8", errors="replace")
    plan = re.findall(r"^1\.\.(\d+)$", text, re.MULTILINE)
    cases = re.findall(r"^(ok|not ok) (\d+) - ([^\n]+)$", text, re.MULTILINE)
    if plan != [str(len(cases))] or [int(i) for _, i, _ in cases] != list(
        range(1, len(cases) + 1)
    ):
        return {}
    outcomes = {name: state == "ok" for state, _, name in cases}
    if len(outcomes) != len(cases) or (proc.returncode == 0) != all(outcomes.values()):
        return {}
    return outcomes


def summarize_suite(outcomes, expected):
    complete = bool(expected) and outcomes.keys() == expected.keys()
    return {
        "complete": complete,
        "passed": sum(outcomes.values()) if complete else 0,
        "total": len(expected),
    }


def verify(cache, result, fetch=False):
    src = sources(cache, fetch=fetch)
    checks = qualify(src)
    target = next(
        x
        for x in json.loads((HERE / "sources.json").read_bytes())
        if x["id"] == "camel"
    )
    suite = read_pinned(cache, target, "suite", fetch)
    gold = tap_suite(src["camel"]["fixed"], suite)
    parent = summarize_suite(tap_suite(src["camel"]["parent"], suite), gold)
    if (
        len(gold) != 34
        or not all(gold.values())
        or not parent["complete"]
        or parent["passed"] >= len(gold)
    ):
        raise ValueError("upstream suite qualification failed")
    expected = {(name, root) for name in src for root in MODELS}
    seen = set()
    upstream = {}
    audited = {}
    measured = {}
    used_requests = set()
    for b in result["blocks"]:
        task, root = b["task"], b["root"]
        if (
            (task, root) not in expected
            or (task, root) in seen
            or set(b["arms"]) != set(ARMS)
        ):
            raise ValueError("unexpected block or arm")
        seen.add((task, root))
        a = b["arms"]
        if a["cross_critic"]["requests"][:2] != a["peer_takes_over"]["requests"][:2]:
            raise ValueError("cross treatments did not share the draft and critic")
        baseline = a["draft"]["raw"]
        for arm in ARMS:
            row = a[arm]
            path = row["requests"]
            families = {
                "draft": [root],
                "evidence_only": [root, root],
                "same_critic": [root] * 3,
                "cross_critic": [root, peer(root), root],
                "peer_takes_over": [root, peer(root), peer(root)],
            }[arm]
            if (
                path[0] != a["draft"]["requests"][0]
                or [result["usage"][k]["model"] for k in path] != families
            ):
                raise ValueError("incorrect logical model calls")
            used_requests.update(path)
            ident = row["edit"]
            edit = result["edits"][ident] if ident is not None else None
            if ident is not None and sha(encode(edit).encode()) != ident:
                raise ValueError("patch identity differs")
            target_key = (task, ident)
            source = apply(src[task]["parent"], edit)
            if target_key not in measured:
                measured[target_key] = measure(source, checks[task])
            raw = measured[target_key]
            fall = arm != "draft" and not accept(baseline, raw)
            chosen = baseline if fall else raw
            if (
                row["raw"] != raw
                or row["retained_draft"] != fall
                or row["solved"] != solved(chosen)
                or row["selected_hidden_passed"] != chosen["hidden"]["passed"]
            ):
                raise ValueError("published grade or acceptance decision differs")
            if task == "camel":
                if ident not in upstream:
                    upstream[ident] = summarize_suite(tap_suite(source, suite), gold)
                applied = a["draft"]["edit"] if fall else ident
                audited.setdefault(root, {})[arm] = {
                    "raw": upstream[ident],
                    "selected": upstream[applied],
                }
    if (
        seen != expected
        or used_requests != result["usage"].keys()
        or len(used_requests) != result["distinct_calls"]
    ):
        raise ValueError("incomplete request or task denominator")
    for arm in ARMS:
        decisions = [b["arms"][arm] for b in result["blocks"]]
        bills = [result["usage"][k] for d in decisions for k in d["requests"]]
        baseline = [b["arms"]["draft"]["solved"] for b in result["blocks"]]
        expected_totals = {
            "reads": len(bills),
            "solved": sum(d["solved"] for d in decisions),
            "raw_solved": sum(solved(d["raw"]) for d in decisions),
            "fallback": sum(d["retained_draft"] for d in decisions),
            "rescued": sum(
                d["solved"] and not base
                for d, base in zip(decisions, baseline, strict=True)
            ),
            "spoiled": sum(
                base and not d["solved"]
                for d, base in zip(decisions, baseline, strict=True)
            ),
        }
        for name in ("prompt_tokens", "output_tokens", "elapsed_ns"):
            expected_totals[name] = sum(r[name] for r in bills)
        observations = Counter(k for r in bills for k in r["native_ns"])
        for name in (
            "load_duration",
            "prompt_eval_duration",
            "eval_duration",
            "total_duration",
        ):
            expected_totals[name] = (
                sum(r["native_ns"][name] for r in bills)
                if observations[name] == len(bills)
                else None
            )
        if (
            expected_totals != result["totals"][arm]
            or dict(observations) != result["timing_observations"][arm]
        ):
            raise ValueError("per-arm costs, timing coverage or grades differ")
    return {
        "checked_blocks": len(seen),
        "checked_arms": len(seen) * len(ARMS),
        "source_sha256": target["suite"]["sha256"],
        "fixed_passed": len(gold),
        "parent": parent,
        "camelcase_upstream": audited,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--results", type=Path, default=HERE / "results.json")
    parser.add_argument(
        "--fetch", action="store_true", help="retrieve missing pinned inputs"
    )
    a = parser.parse_args()
    print(
        json.dumps(
            verify(a.cache, json.loads(a.results.read_bytes()), a.fetch),
            indent=2,
            sort_keys=True,
        )
    )
