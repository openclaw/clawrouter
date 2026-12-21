"""Replay a conditional tiebreak after both frontier chart readers have answered."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path

from release import FILES, read
from replay import validate
from routing import ARMS, candidates, compare

MENUS = {
    "choose_frontier": ("qwen", "gpt"),
    "choose_with_image_reader": ("qwen", "gpt", "panel_llava"),
    "choose_with_table_reader": ("qwen", "gpt", "panel_deplot"),
}


def fit(training):
    """Estimate correct counts by the two visible outputs, with a five-hit Qwen margin."""
    counts = defaultdict(Counter)
    for row in training:
        counts[row["pair"]].update(arm for arm in ARMS if row["hits"][arm])
    return counts


def route(pair, counts, menu):
    qwen, gpt = pair
    if qwen is not None and qwen == gpt:
        return "qwen"
    return max(menu, key=lambda arm: counts.get(pair, {}).get(arm, 0) + 5 * (arm == "qwen"))


def held_out(rows):
    routed = []
    for family in sorted({r["family"] for r in rows}):
        held = [r for r in rows if r["family"] == family]
        images = {r["image"] for r in held}
        train = [r for r in rows if r["family"] != family and r["image"] not in images]
        stats = fit(train)
        for row in held:
            routes = {arm: arm for arm in ARMS}
            routes.update({name: route(row["pair"], stats, menu) for name, menu in MENUS.items()})
            routed.append({**row, "routes": routes})
    return routed


def summary(rows, policy):
    calls = Counter()
    tables = set()
    correct = 0
    pairs = defaultdict(list)
    for row in rows:
        arm = row["routes"][policy]
        hit = row["hits"][arm]
        pairs[row["id"]].append(hit)
        correct += hit
        if policy != "gpt":
            calls["qwen"] += 1
        if policy != "qwen":
            calls["gpt"] += 1
        qwen, gpt = row["pair"]
        if arm.startswith("panel_") and (qwen is None or qwen != gpt):
            calls[arm.removeprefix("panel_")] += 1
            if arm == "panel_deplot":
                tables.add(row["image"])
    if any(len(hits) != 2 for hits in pairs.values()):
        raise ValueError("incomplete binary pair")
    return dict(correct=correct, both_correct=sum(all(hits) for hits in pairs.values()),
                calls=dict(calls), extracted_images=len(tables))


def evaluate(joined, *, last=False, unique=False):
    rows = []
    for item in joined:
        if item["qa"] != "Acc+" or (unique and item["repeated"]):
            continue
        answers = candidates(item, last)
        rows.append(dict(id=item["id"], image=item["image"], family=item["family"],
                         pair=(answers["qwen"], answers["gpt"]),
                         hits={arm: answers[arm] == item["label"].lower() for arm in ARMS}))
    held = held_out(rows)
    return dict(questions=len(held), policies={p: summary(held, p) for p in (*ARMS, *MENUS)},
                paired={a + "_vs_" + b: compare(held, a, b) for a, b in (
                    ("choose_frontier", "qwen"), ("choose_with_table_reader", "qwen"),
                    ("choose_with_table_reader", "panel_deplot"), ("choose_with_table_reader", "choose_frontier"),
                    ("choose_with_table_reader", "choose_with_image_reader"))})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    cache = parser.parse_args().cache
    joined = validate([read(cache, f) for f in FILES])
    print(json.dumps({name: evaluate(joined, **opts) for name, opts in (
        ("first", {}), ("last", {"last": True}), ("unrepeated", {"unique": True}))}, indent=2))
