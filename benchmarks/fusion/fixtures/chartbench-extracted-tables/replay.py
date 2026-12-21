"""Replay ChartBench image-only, table-assisted and frontier-voting conditions."""
import argparse
from collections import Counter, defaultdict
from decimal import Decimal
import json
from pathlib import Path
import random
import re

from release import FILES, read

MODELS = ("llava", "deplot", "gpt", "qwen")
PREFIX = "The key information in the chart has been extracted as below:\n"
NUMBER = re.compile(r"([+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))\s*(%)?\s*[.!]?")
CONTRASTS = (("deplot", "llava"), ("panel_deplot", "panel_llava"),
             ("panel_deplot", "gpt"), ("panel_deplot", "qwen"))


def binary(text):
    match = re.match(r"\s*(yes|no)\b", text, re.I)
    return match[1].lower() if match else None


def number(text):
    match = NUMBER.fullmatch(text.strip())
    if match:
        return Decimal(match[1].replace(",", "")), bool(match[2])
    return None


def numeric_correct(pred, gold):
    if pred is None:
        return False
    value, percent = pred
    target, target_percent = gold
    if percent and not target_percent:
        return False
    allowed = [target]
    if target_percent and not percent:
        allowed.append(target / 100)
    return any(abs(value - x) <= abs(x) * Decimal(".05") for x in allowed)


def vote(gpt, qwen, small):
    counts = Counter(p for p in (gpt, qwen, small) if p is not None)
    if not counts:
        return None
    return max(counts, key=counts.get)  # Insertion order breaks ties: GPT, Qwen, small.


def validate(records):
    questions, *outputs = records
    groups = {}
    keys = {q["id"] for q in questions}
    if len(keys) != len(questions):
        raise ValueError("Repeated organizer question ID")
    for name, data in zip(MODELS, outputs, strict=True):
        by_id = defaultdict(list)
        for r in data:
            by_id[r["id"]].append(r)
        if set(by_id) != keys or (name != "gpt" and any(len(v) != 1 for v in by_id.values())):
            raise ValueError(f"Incomplete or repeated {name} IDs")
        groups[name] = by_id
    joined = []
    for q in questions:
        qa = q["type"]["QA"]
        turns = q["conversation"]
        if qa == "Acc+":
            if sorted(t["label"].lower() for t in turns) != ["no", "yes"]:
                raise ValueError("Unexpected Acc+ record")
            template = "Question: {} Please answer yes or no. Answer:"
        elif qa == "GPT-acc" and len(turns) == 1:
            template = "user:\nAnswer the question using a single word or phrase. {}\nassistant:\n"
        else:
            raise ValueError("Unexpected task or conversation length")
        for i, turn in enumerate(turns):
            item = dict(image=q["image"], family=q["type"]["chart"], question=turn["query"],
                        task=q["type"]["task"], qa=qa, id=q["id"],
                        label=turn["label"], answers={}, repeated=len(groups["gpt"][q["id"]]) > 1)
            prompt = template.format(turn["query"])
            for name in MODELS:
                answers = []
                for r in groups[name][q["id"]]:
                    if r["image"] != q["image"] or r["type"] != q["type"] or len(r["conversation"]) != len(turns):
                        raise ValueError(f"Mismatched {name} record")
                    t = r["conversation"][i]
                    if t["label"] != turn["label"] or not isinstance(t["answer"], str):
                        raise ValueError(f"Mismatched {name} target")
                    query = t["query"]
                    if name == "deplot":
                        if not query.startswith(PREFIX) or not query.endswith("\n" + prompt):
                            raise ValueError("Unexpected DePlot prompt")
                        item["table"] = query[len(PREFIX):-len(prompt)-1]
                    elif query != prompt:
                        raise ValueError(f"Mismatched {name} prompt for {q['id']}")
                    answers.append(t["answer"])
                item["answers"][name] = answers
            joined.append(item)
    return joined


def interval(blocks):
    rng = random.Random(37121)
    draws = []
    for _ in range(2000):
        sample = rng.choices(blocks, k=len(blocks))
        draws.append(100 * sum(d for d, _ in sample) / sum(n for _, n in sample))
    draws.sort()
    return [round(draws[i], 3) for i in (49, 1949)]


def grade(rows, *, last=False, parser=binary):
    predictions = []
    calls = defaultdict(Counter)
    used_images = defaultdict(set)
    for r in rows:
        raw = {m: parser(ans[-1 if last else 0]) for m, ans in r["answers"].items()}
        arms = dict(raw)
        for name in ("llava", "deplot"):
            arm = "panel_" + name
            out = vote(raw["gpt"], raw["qwen"], raw[name])
            arms[arm] = out
            tiebreak = raw["gpt"] is None or raw["gpt"] != raw["qwen"]
            escalate = raw["qwen"] is None or raw["qwen"] != raw[name]
            calls[arm]["small_tiebreaks"] += tiebreak
            calls[arm]["gpt_escalations_after_qwen_small"] += escalate
            if tiebreak:
                used_images[arm].add(r["image"])
        predictions.append((r, arms))
    stats = {}
    for arm in predictions[0][1]:
        pairs = defaultdict(list)
        correct = missing = 0
        for r, answers in predictions:
            hit = answers[arm] == r["label"].lower()
            correct += hit
            missing += answers[arm] is None
            pairs[r["id"]].append(hit)
        stats[arm] = dict(correct=correct, missing=missing, both_correct=sum(all(v) for v in pairs.values()))
    contrasts = {}
    for first, second in CONTRASTS:
        diffs = defaultdict(list)
        paired = defaultdict(list)
        rescued = lost = switches = 0
        for r, answers in predictions:
            target = r["label"].lower()
            delta = int(answers[first] == target) - int(answers[second] == target)
            diffs[r["image"]].append(delta)
            paired[(r["image"], r["id"])].append((answers[first] == target, answers[second] == target))
            rescued += delta > 0
            lost += delta < 0
            switches += answers[first] != answers[second]
        pair_diffs = defaultdict(list)
        for (image, _), turns in paired.items():
            if len(turns) != 2:
                raise ValueError("Both polarities are required for pair accuracy")
            change = int(all(a for a, _ in turns)) - int(all(b for _, b in turns))
            pair_diffs[image].append(change)
        contrasts[first + "_vs_" + second] = dict(pair_interval_points=interval([(sum(ds), len(ds)) for ds in pair_diffs.values()]),
            rescues=rescued, regressions=lost, changed=switches,
            interval_points=interval([(sum(ds), len(ds)) for ds in diffs.values()]))
    return dict(questions=len(rows), pairs=len({r["id"] for r in rows}), images=len({r["image"] for r in rows}),
                arms=stats, contrasts=contrasts, calls={k: dict(v, tiebreak_images=len(used_images[k])) for k,v in calls.items()})


def evaluate(rows):
    binary_rows = [r for r in rows if r["qa"] == "Acc+"]
    numeric = [r for r in rows if r["qa"] == "GPT-acc"]
    num = {}
    for m in MODELS:
        graded = [(number(r["answers"][m][0]), number(r["label"])) for r in numeric]
        valid = [(p, g) for p, g in graded if g is not None]
        num[m] = dict(total=len(graded), numeric_gold=len(valid), parsed=sum(p is not None for p, _ in valid),
                      correct=sum(numeric_correct(p, g) for p, g in valid))
    tables = defaultdict(set)
    for r in rows:
        tables[r["image"]].add(r["table"])
    return dict(first=grade(binary_rows), last=grade(binary_rows, last=True),
                unrepeated=grade([r for r in binary_rows if not r["repeated"]]),
                release_parser=grade(binary_rows, parser=lambda text: "yes" if "yes" in text.lower() else "no"),
                by_task={task: grade([r for r in binary_rows if r["task"] == task])
                         for task in sorted({r["task"] for r in binary_rows})},
                repeated_ids=len({r["id"] for r in rows if r["repeated"]}),
                gpt_binary_repeat_changes=sum(binary(r["answers"]["gpt"][0]) != binary(r["answers"]["gpt"][-1])
                                              for r in binary_rows if r["repeated"]),
                images_with_different_tables=sum(len(v) > 1 for v in tables.values()),
                blank_table_questions=sum(not r["table"].strip() for r in rows), numbers=num)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("cache", type=Path)
    ap.add_argument("--fetch", action="store_true")
    args = ap.parse_args()
    print(json.dumps(evaluate(validate([read(args.cache, m, args.fetch) for m in FILES])), indent=2))
