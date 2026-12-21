"""Score exact text outputs and compare giving labels to a model versus holding them for selection."""

import argparse
import json
import subprocess
from collections import Counter
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
STAGES = {
    "primary": "qwen",
    "retry": "qwen",
    "peer": "llama",
    "qwen_full": "qwen",
    "llama_full": "llama",
}
ROUTES = {
    "qwen": "primary",
    "llama": "peer",
    "qwen_second": "retry",
    "qwen_all_labels": "qwen_full",
    "llama_all_labels": "llama_full",
    "qwen_witness": None,
    "qwen_then_retry": "retry",
    "qwen_then_llama": "peer",
    "qwen_then_all_labels": "qwen_full",
    "qwen_then_llama_all_labels": "llama_full",
}


def verify_packet(packet, labels):
    limited, full = packet["limited"], packet["all_labels"]
    assert set(limited) == set(full) == {"examples", "queries"}
    wi, fi = labels["witness_indexes"], labels["final_indexes"]
    assert sorted(wi + fi) == list(range(len(limited["queries"])))
    assert len(wi) == len(labels["witness"]) and len(fi) == len(labels["final"])
    assert full["examples"] == limited["examples"] + [
        {"input": limited["queries"][i], "output": y}
        for i, y in zip(wi, labels["witness"], strict=True)
    ]
    assert full["queries"] == [limited["queries"][i] for i in fi]
    inputs = [r["input"] for r in limited["examples"]] + limited["queries"]
    assert len(inputs) == len({tuple(x) for x in inputs})


def grade_stage(stage, receipt, labels):
    values = receipt["values"]
    limited = stage in ("primary", "retry", "peer")
    if values is None:
        return {"outcome": "unresolved", "witness": False}
    if limited:
        witness = [values[i] for i in labels["witness_indexes"]] == labels["witness"]
        final = [values[i] for i in labels["final_indexes"]]
    else:
        witness = None
        final = values
    return {
        "outcome": "correct" if final == labels["final"] else "wrong",
        "witness": witness,
    }


def select(arms, route):
    alternate = ROUTES[route]
    if route in ("qwen", "llama", "qwen_second", "qwen_all_labels", "llama_all_labels"):
        return arms[alternate]["outcome"], [alternate]
    if arms["primary"]["witness"]:
        return arms["primary"]["outcome"], ["primary"]
    if alternate is None:
        return "unresolved", ["primary"]
    if alternate in ("qwen_full", "llama_full") or arms[alternate]["witness"]:
        return arms[alternate]["outcome"], ["primary", alternate]
    return "unresolved", ["primary", alternate]


def route_scores(labels, receipts, route_names):
    arms = {s: grade_stage(s, r, labels) for s, r in receipts.items()}
    routes = {}
    for name in route_names:
        outcome, used = select(arms, name)
        routes[name] = {
            "outcome": outcome,
            "calls": len(used),
            "tokens": sum(receipts[s]["input"] + receipts[s]["output"] for s in used),
        }
    return arms, routes


def scores(labels, receipts):
    arms, routes = route_scores(labels, {s: receipts[s] for s in STAGES}, ROUTES)
    if "untitled_qwen" in receipts:
        _, untitled = route_scores(
            labels,
            {"primary": receipts["untitled_qwen"], "peer": receipts["untitled_llama"]},
            ("qwen", "llama", "qwen_witness", "qwen_then_llama"),
        )
        routes.update({"untitled_" + name: result for name, result in untitled.items()})
    return {
        "id": labels["id"],
        "category": labels["group"],
        "n_final": len(labels["final"]),
        "oracle_peer": any(
            arms[s]["outcome"] == "correct" for s in ("primary", "peer")
        ),
        "oracle_retry": any(
            arms[s]["outcome"] == "correct" for s in ("primary", "retry")
        ),
        "routes": routes,
    }


def summarize(rows):
    totals = {}
    for route in rows[0]["routes"]:
        entries = [r["routes"][route] for r in rows]
        totals[route] = {
            "outcomes": dict(Counter(x["outcome"] for x in entries)),
            "calls": sum(x["calls"] for x in entries),
            "tokens": sum(x["tokens"] for x in entries),
        }
    comparisons = {}
    pairs_to_compare = [
        ("qwen", "qwen_then_llama"),
        ("llama", "qwen_then_llama"),
        ("qwen_then_retry", "qwen_then_llama"),
        ("qwen_all_labels", "qwen_then_llama"),
        ("llama_all_labels", "qwen_then_llama"),
        ("qwen", "qwen_all_labels"),
        ("llama", "llama_all_labels"),
        ("qwen", "qwen_then_all_labels"),
        ("qwen_then_llama", "qwen_then_all_labels"),
        ("qwen_then_llama", "qwen_then_llama_all_labels"),
    ]
    if "untitled_qwen" in totals:
        pairs_to_compare.extend(
            (baseline, "qwen_then_llama_all_labels")
            for baseline in (
                "qwen",
                "qwen_all_labels",
                "untitled_llama",
                "qwen_then_all_labels",
            )
        )
        pairs_to_compare.extend(
            ("untitled_" + r, r)
            for r in ("qwen", "llama", "qwen_witness", "qwen_then_llama")
        )
    for first, second in pairs_to_compare:
        pairs = [
            tuple(r["routes"][a]["outcome"] == "correct" for a in (first, second))
            for r in rows
        ]
        comparisons[first + "_to_" + second] = {
            "rescues": sum(b and not a for a, b in pairs),
            "harms": sum(a and not b for a, b in pairs),
            "call_delta": totals[second]["calls"] - totals[first]["calls"],
            "token_delta": totals[second]["tokens"] - totals[first]["tokens"],
        }
    by_category = {}
    for group in sorted({r["category"] for r in rows}):
        subset = [r for r in rows if r["category"] == group]
        by_category[group] = {
            "cases": len(subset),
            "correct": {
                s: sum(r["routes"][s]["outcome"] == "correct" for r in subset)
                for s in totals
            },
        }
    return {
        "cases": len(rows),
        "final_queries": sum(r["n_final"] for r in rows),
        "oracle_qwen_llama": sum(r["oracle_peer"] for r in rows),
        "oracle_two_qwen": sum(r["oracle_retry"] for r in rows),
        "routes": totals,
        "paired_changes": comparisons,
        "by_category": by_category,
    }


def measure(folder, *, intent=False):
    pins = json.loads(
        (HERE / ("intent-pins.json" if intent else "pins.json")).read_bytes()
    )
    stages = (
        {**STAGES, "untitled_qwen": "qwen", "untitled_llama": "llama"}
        if intent
        else STAGES
    )

    def read(key):
        raw = (folder / (key + ".json")).read_bytes()
        assert sha256(raw).hexdigest() == pins[key]
        return json.loads(raw)

    packets, labels = read("visible"), read("labels")
    assert len(labels) == len(packets) == pins["cases"]
    native = json.loads(
        subprocess.check_output(
            [
                "node",
                HERE / "infer.mjs",
                "score",
                folder,
                "intent" if intent else "selection",
            ]
        )
    )
    receipts = {r["id"]: {} for r in labels}
    assert len(receipts) == len(labels)
    for r in native["rows"]:
        assert r["name"] == stages[r["stage"]] and r["stage"] not in receipts[r["id"]]
        receipts[r["id"]][r["stage"]] = r
    rows = []
    for packet, truth in zip(packets, labels, strict=True):
        assert (
            packet["id"] == truth["id"]
            and receipts[truth["id"]].keys() == stages.keys()
        )
        if intent:
            assert (
                set(packet) == {"id", "limited", "all_labels", "title"}
                and packet["title"]
            )
        verify_packet(packet, truth)
        rows.append(scores(truth, receipts[truth["id"]]))
    return {
        "seal": native["seal"],
        "actual_calls": len(native["rows"]),
        "actual_tokens": sum(r["input"] + r["output"] for r in native["rows"]),
        "final_order_changes": sum(
            r["final_indexes"] != sorted(r["final_indexes"]) for r in labels
        ),
        "by_stage_response_quality": {
            stage: {
                "truncated": sum(
                    r["finish"] == "length"
                    for r in native["rows"]
                    if r["stage"] == stage
                ),
                "malformed_complete": sum(
                    r["finish"] == "stop" and r["values"] is None
                    for r in native["rows"]
                    if r["stage"] == stage
                ),
            }
            for stage in stages
        },
        "truncated": sum(r["finish"] == "length" for r in native["rows"]),
        "unusable_responses": sum(r["values"] is None for r in native["rows"]),
        "rows_digest": sha256(
            json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest(),
        **summarize(rows),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--intent", action="store_true")
    a = p.parse_args()
    print(json.dumps(measure(a.folder, intent=a.intent), indent=2))
