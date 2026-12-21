"""Select a released frontier answer using only agreement in the raw text."""
import argparse
from collections import Counter, defaultdict
from decimal import Decimal
import json
from pathlib import Path
import random
import re

from release import load

MODELS = {"claude": "Claude-3-5-Sonnet", "gpt": "GPT-4o", "gemini": "Gemini-1-5-Pro"}
NUMBER = r"[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"
COUNT = re.compile(rf"there (?:are|is) ({NUMBER}) (?:lines?|subplots?|(?:explicitly )?labeled ticks?|(?:discrete )?labels?)"
                   r"(?: in the (?:plot|chart|figure|legend))?")


def key(response, strict=False):
    value = " ".join(response.casefold().split()).removesuffix(".").strip()
    if not value:
        return None
    if strict:
        return ("text", value)
    if value in {"not applicable", "n/a"}:
        return ("na",)
    yesno = re.match(r"^(yes|no)(?:$|[,!.]\s)", value)
    if yesno:
        return ("boolean", yesno[1])
    literal = re.fullmatch(rf"({NUMBER})\s*(%?)", value)
    if literal:
        return ("number", Decimal(literal[1].replace(",", "")), literal[2])
    count = COUNT.fullmatch(value)
    if count:
        return ("number", Decimal(count[1].replace(",", "")), "")
    return ("text", value)


def decide(raw, strict=False):
    """The third reader is needed only when GPT offers a usable alternative."""
    anchor, peer = key(raw["claude"], strict), key(raw["gpt"], strict)
    if peer is None or peer == anchor:
        return False, False
    return peer == key(raw["gemini"], strict), True


def task_index(questions, split):
    index = {}
    for fig, row in questions.items():
        if str(row["figure_id"]) != fig:
            raise ValueError("official figure ID mismatch")
        if split == "reasoning":
            index[fig] = (row["figure_id"], row["inst_category"], row["query"])
        else:
            if len(row["qids"]) != 4:
                raise ValueError("expected four descriptive questions per figure")
            for pos, qid in enumerate(row["qids"]):
                index[f"{fig}_{pos}"] = (row["figure_id"], qid, pos)
    return index


def join(split, questions, generations, grades):
    index = task_index(questions, split)
    files = [mapping for model in MODELS for mapping in (generations[model], grades[model])]
    if any(mapping.keys() - index.keys() for mapping in files):
        raise ValueError("unknown release question")
    missing = invalid = 0
    rows = []
    for name, (figure, category, prompt) in index.items():
        if any(name not in mapping for mapping in files):
            missing += 1
            continue
        raw, scores = {}, {}
        for model in MODELS:
            gen, grade = generations[model][name], grades[model][name]
            if split == "descriptive":
                identity = (gen["figure_id"], gen["qid"], gen["subq_idx"], grade["resp_id"])
            else:
                identity = (gen["figure_id"], gen["inst_category"], gen["raw_question"], str(grade["figure_id"]))
            if identity != (figure, category, prompt, name) or not isinstance(gen["response"], str):
                raise ValueError(f"mismatched {model} question {name}")
            raw[model] = gen["response"]
            scores[model] = grade["score"]
        if any(type(score) is not int or score not in (0, 1) for score in scores.values()):
            invalid += 1
            continue
        rows.append((figure, category, raw, scores))
    return rows, {"missing": missing, "invalid_scores": invalid}


def paired(blocks):
    rng = random.Random(20261221)
    draws = []
    for _ in range(2000):
        sample = rng.choices(blocks, k=len(blocks))
        draws.append(100 * sum(d for d, _ in sample) / sum(n for _, n in sample))
    draws.sort()
    return [round(draws[49], 3), round(draws[1949], 3)]


def evaluate(rows, strict=False):
    singles = {m: sum(scores[m] for _, _, _, scores in rows) for m in MODELS}
    best = max(MODELS, key=singles.get)
    comparators = dict.fromkeys(("claude", best))
    blocks = {base: defaultdict(list) for base in comparators}
    alternate_blocks = defaultdict(list)
    rescues, losses, totals = Counter(), Counter(), Counter()
    families = defaultdict(Counter)
    for fig, category, raw, scores in rows:
        switch, third = decide(raw, strict)
        selected = "gpt" if switch else "claude"
        hit = scores[selected]
        totals["correct"] += hit
        alternate = scores["gemini"] if switch else hit
        totals["alternate_peer_correct"] += alternate
        alternate_blocks[fig].append(alternate - scores["claude"])
        totals["switches"] += switch
        totals["third_calls"] += third
        if switch:
            literal_agreement = raw["gpt"] == raw["gemini"]
            conflict = scores["gpt"] != scores["gemini"]
            totals["literal_peer_agreement_on_switch"] += literal_agreement
            totals["peer_grade_conflicts_on_switch"] += conflict
            totals["literal_peer_grade_conflicts_on_switch"] += literal_agreement and conflict
        totals["lower_peer_score_correct"] += min(scores["gpt"], scores["gemini"]) if switch else hit
        totals["upper_peer_score_correct"] += max(scores["gpt"], scores["gemini"]) if switch else hit
        totals["oracle_correct"] += max(scores.values())
        for base in comparators:
            diff = hit - scores[base]
            blocks[base][fig].append(diff)
            rescues[base] += diff > 0
            losses[base] += diff < 0
        family = families[category]
        family["questions"] += 1
        family["correct"] += hit
        family["switches"] += switch
        for model in MODELS:
            family[model] += scores[model]
    return dict(singles=singles, best=best, **totals,
                alternate_peer_vs_claude_interval=paired([(sum(ds), len(ds)) for ds in alternate_blocks.values()]),
                calls={"claude": len(rows), "gpt": len(rows), "gemini": totals["third_calls"]},
                paired={base: dict(rescues=rescues[base], regressions=losses[base],
                                   interval_points=paired([(sum(ds), len(ds)) for ds in blocks[base].values()]))
                        for base in comparators}, families=dict(families))


def replay(cache, fetch):
    results = {}
    for split in ("descriptive", "reasoning"):
        suffix = f"{split}_val.json"
        questions = load(cache, suffix, fetch)
        gens = {m: load(cache, f"gen-{name}-{suffix}", fetch) for m, name in MODELS.items()}
        grades = {m: load(cache, f"scores-{name}-{suffix}", fetch) for m, name in MODELS.items()}
        rows, excluded = join(split, questions, gens, grades)
        if not rows:
            raise ValueError(f"no scorable {split} rows")
        results[split] = dict(questions=len(rows), figures=len({r[0] for r in rows}), excluded=excluded,
                              typed=evaluate(rows), strict=evaluate(rows, True))
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="download missing pinned JSON to the cache")
    args = parser.parse_args()
    print(json.dumps(replay(args.cache, args.fetch), indent=2))
