"""Separate collector errors, empty replies and unusable grids in the frontier archive."""

import argparse
import json
from collections import Counter, defaultdict
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

from cell_repair import MODELS, read_sources
from replay import shape


def recover_rows(answers, raw):
    if answers != [None] or not isinstance(raw, str):
        return None
    lines = [line for line in raw.splitlines() if line.strip()]
    if not 1 <= len(lines) <= 30:
        return None
    try:
        board = [json.loads(line) for line in lines]
    except (ValueError, RecursionError):
        return None
    return board if shape(board) else None


def evidence(answers, raw, usage, cost):
    if not isinstance(raw, str):
        raise TypeError("expected the source raw-output string")
    if raw.startswith("Generation failed:"):
        if (
            "RetryError" not in raw
            or "JSONDecodeError" not in raw
            or any(usage)
            or cost
        ):
            raise ValueError("unknown collector failure")
        kind = "collector_error"
    elif not raw.strip():
        if usage[1] != 0:
            raise ValueError("empty response recorded generated tokens")
        kind = "empty_no_output_tokens"
    else:
        kind = "response"
    return kind, recover_rows(answers, raw)


def evaluate(tasks, panels, details, keys, lead, peer):
    totals = defaultdict(Counter)
    prices = defaultdict(Decimal)
    balanced = defaultdict(Fraction)
    for key in sorted(keys):
        gold = [r["output"] for r in tasks[key]["test"]]
        a = panels[key][lead][0]
        b = panels[key][peer][0]
        recovered = details[key, lead][1]
        fallback = None in a
        calls = (lead, peer) if fallback else (lead,)
        for name, delivered, used in (
            ("lead", a, (lead,)),
            ("peer", b, (peer,)),
            ("lead_row_stream", [recovered] if recovered is not None else a, (lead,)),
            ("replace_bundle", b if fallback else a, calls),
            (
                "fill_missing_boards",
                [z if y is None else y for y, z in zip(a, b, strict=True)]
                if fallback
                else a,
                calls,
            ),
        ):
            t = totals[name]
            reference = a
            score = 0
            for before, output, answer in zip(reference, delivered, gold, strict=True):
                t["rescues"] += before != answer and output == answer
                t["losses"] += before == answer and output != answer
                t["invalid_boards"] += output is None
                score += output == answer
            balanced[name] += Fraction(score, len(gold))
            t["boards"] += len(gold)
            t["exact_boards"] += score
            t["puzzles"] += 1
            for model in used:
                t["recorded_requests"] += 1
                t["collector_errors"] += details[key, model][0] == "collector_error"
                t["tokens"] += panels[key][model][1]
                prices[name] += panels[key][model][2]
    return {
        k: {
            **v,
            "puzzle_balanced_pct": round(float(100 * balanced[k] / len(keys)), 4),
            "recorded_cost_usd": str(prices[k]),
        }
        for k, v in totals.items()
    }


def study(cache):
    details = {}

    def inspect(key, model, answers, original, raw, usage, cost):
        if original != answers:
            raise ValueError(
                "source has a wrong board count or a non-null malformed prediction"
            )
        details[key, model] = evidence(answers, raw, usage, cost)

    tasks, panels = read_sources(cache, observe_response=inspect)
    sources = defaultdict(lambda: defaultdict(Counter))
    for (key, model), (kind, recovered) in details.items():
        t = sources[model][kind]
        answers = panels[key][model][0]
        t["puzzles"] += 1
        t["boards"] += len(answers)
        t["invalid_boards"] += answers.count(None)
        if recovered is not None:
            t["row_stream_boards"] += 1
            t["row_stream_exact"] += recovered == tasks[key]["test"][0]["output"]
    pairs = {}
    for lead, peer in (
        (MODELS[2], MODELS[0]),
        (MODELS[0], MODELS[2]),
        (MODELS[0], MODELS[1]),
    ):
        complete = {
            key
            for key in tasks
            if all(details[key, who][0] == "response" for who in (lead, peer))
        }
        pairs[lead + "/" + peer] = {
            name: evaluate(tasks, panels, details, keys, lead, peer)
            for name, keys in (
                ("all", set(tasks)),
                ("both_returned_text", complete),
                ("collector_or_empty_in_pair", set(tasks) - complete),
            )
        }
    return {"source": sources, "pairs": pairs}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
