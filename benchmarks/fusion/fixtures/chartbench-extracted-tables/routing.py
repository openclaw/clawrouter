"""Choose a chart reader using only question wording, with entire chart families held out."""
import argparse
from collections import Counter, defaultdict
from functools import lru_cache
import json
from pathlib import Path
import random
import re
from statistics import mean

from release import FILES, read
from replay import binary, interval, validate, vote

ARMS = ("qwen", "gpt", "panel_llava", "panel_deplot")
MENUS = {"solo": ARMS[:2], "with_llava": ARMS[:3], "with_deplot": (*ARMS[:2], "panel_deplot")}


def signature(text):
    return tuple(re.findall(r"[^\W\d_]+|#", re.sub(r"\d+(?:[.,]\d+)*", "#", text.casefold())))


@lru_cache(maxsize=8192)
def features(words):
    return {(w,) for w in words} | set(zip(words, words[1:]))


@lru_cache(maxsize=131072)
def similarity(a, b):
    left, right = features(a), features(b)
    overlap = len(left & right)
    return overlap / (len(left) + len(right) - overlap) if overlap else 0.


def candidates(row, last):
    raw = {k: binary(values[-1 if last else 0]) for k, values in row["answers"].items()}
    return {**raw, **{"panel_" + small: vote(raw["gpt"], raw["qwen"], raw[small]) for small in ("llava", "deplot")}}


def train(rows):
    images = defaultdict(list)
    for r in rows:
        images[r["image"]].append(r)
    # Use ten prior image-equivalents, then admit equal weight per neighboring image.
    prior = {arm: 10 * mean(r["hits"][arm] for r in rows) for arm in ARMS}

    def rank(words):
        neighbors = defaultdict(list)
        for records in images.values():
            similarities = [similarity(words, r["signature"]) for r in records]
            best = max(similarities)
            if best:
                neighbors[best].append([r["hits"] for r, sim in zip(records, similarities) if sim == best])
        scores = prior.copy()
        remaining = 20
        for level in sorted(neighbors, reverse=True):
            tied_images = neighbors[level]
            weight = min(1., remaining / len(tied_images))
            for hits in tied_images:
                for arm in ARMS:
                    scores[arm] += weight * sum(h[arm] for h in hits) / len(hits)
            remaining -= len(tied_images)
            if remaining <= 0:
                break
        routes = {}
        for name, arms in MENUS.items():
            best = max(scores[arm] for arm in arms)
            routes[name] = next(arm for arm in arms if best - scores[arm] < 1e-12)
        return routes
    return rank


def assign(rows, *, remove_templates):
    families = sorted({r["family"] for r in rows})
    sizes = {}
    output = []
    for family in families:
        held = [r for r in rows if r["family"] == family]
        words = {r["signature"] for r in held}
        held_images = {r["image"] for r in held}
        dev = [r for r in rows if r["family"] != family and r["image"] not in held_images
               and (not remove_templates or r["signature"] not in words)]
        if not dev:
            raise ValueError("No calibration questions outside held family")
        sizes[family] = len(dev)
        rank = train(dev)
        choices = {w: rank(w) for w in sorted(words)}
        output.extend({**r, "routes": {**{arm: arm for arm in ARMS}, **choices[r["signature"]]}} for r in held)
    return output, sizes


def compare(rows, arm, base):
    diffs = defaultdict(list)
    rescues = losses = 0
    for r in rows:
        h, k = (r["hits"][r["routes"][s]] for s in (arm, base))
        diff = int(h) - int(k)
        diffs[r["image"]].append(diff)
        rescues += diff > 0
        losses += diff < 0
    return dict(rescues=rescues, regressions=losses, interval_points=interval([(sum(ds), len(ds)) for ds in diffs.values()]))


def summarize(rows):
    report = {}
    for name in (*ARMS, *MENUS):
        counts = Counter()
        picks = Counter()
        tables = set()
        pairs = defaultdict(list)
        for r in rows:
            arm = r["routes"][name]
            picks[arm] += 1
            pairs[r["id"]].append(r["hits"][arm])
            if arm in ("qwen", "gpt"):
                counts[arm] += 1
            else:
                counts["qwen"] += 1
                counts["gpt"] += 1
                a, b = r["answers"]["gpt"], r["answers"]["qwen"]
                if a is None or a != b:
                    counts["llava"] += 1
                    if arm == "panel_deplot":
                        tables.add(r["image"])
        if any(len(h) != 2 for h in pairs.values()):
            raise ValueError("Incomplete binary pair")
        report[name] = dict(correct=sum(sum(h) for h in pairs.values()), both_correct=sum(all(h) for h in pairs.values()),
                            selected=dict(picks), calls=dict(counts), extracted_images=len(tables))
    return report


def shuffled(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[r["family"]].append(r)
    rng = random.Random(9125)
    scores = []
    for _ in range(200):
        correct = 0
        for records in groups.values():
            chosen = [r["routes"]["with_deplot"] for r in records]
            rng.shuffle(chosen)
            correct += sum(r["hits"][arm] for r, arm in zip(records, chosen))
        scores.append(correct)
    return dict(mean=round(mean(scores), 2), low=sorted(scores)[4], high=sorted(scores)[194])


def evaluate(joined, last=False, unique=False, remove_templates=False):
    rows = []
    for r in joined:
        if r["qa"] != "Acc+" or (unique and r["repeated"]):
            continue
        answers = candidates(r, last)
        rows.append(dict(image=r["image"], family=r["family"], id=r["id"], signature=signature(r["question"]),
                         answers=answers, hits={a: answers[a] == r["label"].lower() for a in ARMS}))
    held, sizes = assign(rows, remove_templates=remove_templates)
    return dict(questions=len(held), images=len({r["image"] for r in held}), training=sizes, policies=summarize(held),
                paired={a + "_vs_" + b: compare(held, a, b) for a, b in
                        [("solo", "qwen"), ("with_deplot", "qwen"), ("with_deplot", "solo"), ("with_deplot", "with_llava")]},
                shuffled=shuffled(held))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    items = validate([read(args.cache, m) for m in FILES])
    print(json.dumps({name: evaluate(items, **args) for name, args in
                      (("primary", {}), ("template_disjoint", {"remove_templates": True}),
                       ("last", {"last": True}), ("unrepeated", {"unique": True}))}, indent=2))
