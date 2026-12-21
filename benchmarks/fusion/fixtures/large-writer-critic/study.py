"""Compare who revises the same draft following an executable public check."""

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

from checks import grade, qualify
from tasks import BRIEFS, HERE, PUBLIC, sources

sys.path.append(str(HERE.parent / "verified-factual-handoffs"))
from local_receipts import DURATIONS, JUDGE, PINS, WRITER, checked_run, key

MODELS = (JUDGE, WRITER)
ARMS = ("draft", "evidence_only", "same_critic", "cross_critic", "peer_takes_over")
PATCH = {
    "type": "object",
    "required": ["edits"],
    "additionalProperties": False,
    "properties": {
        "edits": {
            "type": "array",
            "maxItems": 8,
            "items": {
                "type": "object",
                "required": ["first", "last", "replacement"],
                "additionalProperties": False,
                "properties": {
                    "first": {"type": "integer", "minimum": 1},
                    "last": {"type": "integer", "minimum": 1},
                    "replacement": {"type": "string"},
                },
            },
        }
    },
}
ADVICE = {
    "type": "object",
    "required": ["advice"],
    "additionalProperties": False,
    "properties": {"advice": {"type": "string"}},
}
EDIT_FORMAT = (
    "Return JSON with edits against the numbered ORIGINAL file. Each {first,last,replacement} "
    "replaces an inclusive range of original 1-based lines. Give replacement text without line numbers or a final newline. "
    "Use at most eight nonoverlapping edits. Keep the rest of the module."
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def ask(model, messages, *, critic=False):
    return {
        "model": model,
        "messages": messages,
        "stream": False,
        "think": False,
        "format": ADVICE if critic else PATCH,
        "options": {
            "temperature": 0,
            "seed": 37,
            "num_ctx": 8192,
            "num_predict": 240 if critic else 768,
        },
        "keep_alive": "2m",
    }


def native_projection(data):
    m = data.get("message", {})
    return {
        "answer_only": m.get("role") == "assistant"
        and not any(
            m.get(field) for field in ("refusal", "tool_calls", "function_call")
        )
    }


def parse(receipt):
    if (
        receipt["stop"] != "stop"
        or receipt["message_role"] != "assistant"
        or not receipt["projection"]["answer_only"]
    ):
        return None

    def unique(pairs):
        d = dict(pairs)
        if len(d) != len(pairs):
            raise ValueError("duplicate JSON key")
        return d

    try:
        return json.loads(receipt["answer"], object_pairs_hook=unique)
    except ValueError:
        return None


def apply(source, obj):
    if not isinstance(obj, dict) or set(obj) != {"edits"}:
        return None
    edits = obj["edits"]
    if not isinstance(edits, list) or len(edits) > 8:
        return None
    lines = source.splitlines()
    ranges = []
    for edit in edits:
        if not isinstance(edit, dict) or set(edit) != {"first", "last", "replacement"}:
            return None
        first, last, value = edit["first"], edit["last"], edit["replacement"]
        if (
            type(first) is not int
            or type(last) is not int
            or not isinstance(value, str)
            or not 1 <= first <= last <= len(lines)
        ):
            return None
        ranges.append((first, last, value))
    ranges.sort()
    if any(a[1] >= b[0] for a, b in pairwise(ranges)):
        return None
    for first, last, value in reversed(ranges):
        lines[first - 1 : last] = value.splitlines()
    return "\n".join(lines) + ("\n" if source.endswith("\n") else "")


def first_message(name, parent, public):
    numbered = "\n".join(
        f"{i}: {line}" for i, line in enumerate(parent.splitlines(), 1)
    )
    example = encode({"args": PUBLIC[name][0], "expected": public["expected"][0]})
    return {
        "role": "user",
        "content": f"Repair this JavaScript module. {BRIEFS[name]}\nExample call: {example}\n{EDIT_FORMAT}\n\n{numbered}",
    }


def status(result):
    return {k: result[k] for k in ("executable", "passed", "total", "first_failure")}


def feedback(public):
    return (
        "The executable public check on the draft returned "
        + encode(status(public))
        + "."
    )


def critic_message(public):
    return {
        "role": "user",
        "content": feedback(public)
        + " Review the draft against the request. Give concise, actionable implementation feedback for the writer. If no change is justified say so. Return JSON with one advice string.",
    }


def revise_message(public, advice):
    extra = "" if advice is None else "\nReview feedback: " + advice
    return {
        "role": "user",
        "content": feedback(public)
        + extra
        + "\nSubmit the complete final set of edits, including any original edits you retain. "
        + EDIT_FORMAT,
    }


def peer(root):
    return WRITER if root == JUDGE else JUDGE


def collect(journal, requests):
    records = {}
    for model in MODELS:
        jobs = sorted((k, r) for k, r in requests.items() if r["model"] == model)
        for k, req in jobs:
            records[k] = journal.ask(req, project=native_projection)
    return records


def advice_text(receipt):
    obj = parse(receipt)
    if (
        isinstance(obj, dict)
        and set(obj) == {"advice"}
        and isinstance(obj["advice"], str)
        and obj["advice"].strip()
    ):
        return obj["advice"].strip()
    return "(no usable review)"


def generate(inputs, checks, journal, reported_public=None):
    specs, requests = {}, {}

    def queue(req):
        k = key(req)
        requests[k] = req
        return k

    for name, versions in inputs.items():
        initial = first_message(name, versions["parent"], checks[name]["public"])
        for root in MODELS:
            specs[name, root] = {"first": initial, "draft": queue(ask(root, [initial]))}
    records = collect(journal, requests)
    requests.clear()
    for (name, root), block in specs.items():
        draft = records[block["draft"]]
        source = apply(inputs[name]["parent"], parse(draft))
        public = grade(source, checks[name]["public"])
        if reported_public is not None and (name, root) in reported_public:
            public = reported_public[name, root]
        history = [block["first"], {"role": "assistant", "content": draft["answer"]}]
        block.update(public=public, history=history)
        messages = [*history, critic_message(public)]
        block["self_review"] = queue(ask(root, messages, critic=True))
        block["cross_review"] = queue(ask(peer(root), messages, critic=True))
    records.update(collect(journal, requests))
    requests.clear()
    for (_, root), block in specs.items():
        for arm, model, review in (
            ("evidence_only", root, None),
            ("same_critic", root, "self_review"),
            ("cross_critic", root, "cross_review"),
            ("peer_takes_over", peer(root), "cross_review"),
        ):
            advice = advice_text(records[block[review]]) if review else None
            block[arm] = queue(
                ask(model, [*block["history"], revise_message(block["public"], advice)])
            )
    records.update(collect(journal, requests))
    if records.keys() != journal.done.keys():
        raise ValueError("unexpected requests in native journal")
    return specs, records


def measure(source, checks):
    return {
        group: {k: v for k, v in grade(source, c).items() if k != "first_failure"}
        for group, c in checks.items()
    }


def solved(metrics):
    return all(v["executable"] and v["passed"] == v["total"] for v in metrics.values())


def accept(draft, revision):
    return (
        revision["public"]["executable"]
        and revision["public"]["passed"] >= draft["public"]["passed"]
    )


def run(inputs, journal, *, reported_public=None):
    checks = qualify(inputs)
    specs, records = generate(inputs, checks, journal, reported_public)
    blocks = []
    totals = defaultdict(Counter)
    timing_counts = defaultdict(Counter)
    unique_edits = {}
    for (name, root), b in specs.items():
        raw_metrics = {}
        arms = {}
        for arm in ARMS:
            receipt = records[b[arm]]
            edits = parse(receipt)
            source = apply(inputs[name]["parent"], edits)
            patch_id = None
            if source is not None:
                patch_id = sha(encode(edits).encode())
                unique_edits[patch_id] = edits
            raw_metrics[arm] = measure(source, checks[name])
            keeps = arm == "draft" or accept(raw_metrics["draft"], raw_metrics[arm])
            selected = raw_metrics[arm] if keeps else raw_metrics["draft"]
            passed = solved(selected)
            path = [b["draft"]]
            if arm == "same_critic":
                path.append(b["self_review"])
            elif arm in ("cross_critic", "peer_takes_over"):
                path.append(b["cross_review"])
            if arm != "draft":
                path.append(b[arm])
            costs = Counter()
            for k in path:
                r = records[k]
                timing_counts[arm].update(r.get("native_ns", {}).keys())
                costs.update(
                    reads=1,
                    prompt_tokens=r["prompt_tokens"],
                    output_tokens=r["output_tokens"],
                    elapsed_ns=r["elapsed_ns"],
                    **r.get("native_ns", {}),
                )
            totals[arm].update(costs)
            totals[arm].update(
                solved=passed,
                raw_solved=solved(raw_metrics[arm]),
                fallback=not keeps,
                rescued=passed and not solved(raw_metrics["draft"]),
                spoiled=not passed and solved(raw_metrics["draft"]),
            )
            arms[arm] = {
                "edit": patch_id,
                "raw": raw_metrics[arm],
                "retained_draft": not keeps,
                "solved": passed,
                "selected_hidden_passed": selected["hidden"]["passed"],
                "requests": path,
            }
        blocks.append({"task": name, "root": root, "arms": arms})
    for arm, counts in totals.items():
        for field in DURATIONS:
            if timing_counts[arm][field] != counts["reads"]:
                counts[field] = None
    usage = {
        k: {
            "model": v["model"],
            "stop": v["stop"],
            "prompt_tokens": v["prompt_tokens"],
            "output_tokens": v["output_tokens"],
            "elapsed_ns": v["elapsed_ns"],
            "native_ns": v.get("native_ns", {}),
        }
        for k, v in records.items()
    }
    return {
        "models": PINS,
        "tasks": len(inputs),
        "blocks": blocks,
        "distinct_calls": len(records),
        "usage": usage,
        "totals": totals,
        "edits": unique_edits,
        "timing_observations": timing_counts,
        "new_paid_cost_usd": 0,
        "qualification": {
            name: {
                g: grade(versions["parent"], c)["passed"]
                for g, c in checks[name].items()
            }
            for name, versions in inputs.items()
        },
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("fetch", "acquire", "replay"))
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    inputs = sources(args.cache, fetch=args.mode == "fetch")
    if args.mode == "fetch":
        qualified = qualify(inputs)
        print("Qualified", len(qualified), "pinned repairs.")
    else:
        if shutil.which("deno") is None:
            p.error("Deno is required")
        result = checked_run(
            inputs, args.cache / "calls.jsonl", args.mode, evaluate=run, models=MODELS
        )
        result["runtime"] = subprocess.check_output(
            ["deno", "--version"], text=True
        ).splitlines()[0]
        print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))
