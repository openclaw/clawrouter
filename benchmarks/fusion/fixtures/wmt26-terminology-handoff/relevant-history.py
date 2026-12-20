"""Measure annotated English terms accessible to a translator under the same history budget."""
import argparse
from collections import Counter
import hashlib
import itertools
import json
from pathlib import Path
import re
from statistics import mean
import subprocess

from history import HERE, SYSTEMS, norm, release_reader
from replay import interval, normalized

BUDGET = 80_000


def nearest_panels(selected, lengths, panels):
    target_size = sum(lengths[i] for i in selected)
    eligible = [(abs(size - target_size), panel) for size, panel in panels[len(selected)] if panel != selected]
    distance = min(d for d, _ in eligible)
    return distance, [p for d, p in eligible if d == distance]


def run(read):
    samples = read("data/public/track2/sample.finance.zhen.json")
    examples = [dict(source=row["zh"], target=row["en"]) for row in samples]
    sources = read("data/public/track2/text.finance.zhen.json")
    plans = json.loads(subprocess.check_output(["node", HERE / "relevant-history.mjs"],
                       input=json.dumps(dict(documents=sources, examples=examples)), text=True))
    seal = hashlib.sha256(json.dumps(plans, sort_keys=True).encode()).hexdigest()
    lengths = [len(e["source"]) + len(e["target"]) for e in examples]
    targets = [normalized(e["target"]) for e in examples]
    public = [norm(e["source"]) for e in examples]
    panels = {}
    for count in {len(p["relevant-history"]) for p in plans}:
        panels[count] = []
        for p in itertools.combinations(range(len(samples)), count):
            size = sum(lengths[j] for j in p)
            if size <= BUDGET:
                panels[count].append((size, p))

    gold = read("data/unified/hkma.finance.zhen.track2.json")
    folder, system = SYSTEMS["history"]
    predictions = [read(f"data/submissions/{folder}/track2/{system}.{mode}.finance.zhen.json") for mode in ("noterm", "sample")]
    if any(len(values) != len(sources) for values in predictions):
        raise ValueError("Incomplete GPT workflow outputs")
    rows = []
    matches = {}
    patterns = {}
    opportunities = {"absent_unguided": Counter(), "appeared_with_published_history": Counter()}
    for i, (doc, source, plan) in enumerate(zip(gold["documents"], sources, plans, strict=True)):
        if len(doc["paragraphs"]) != 1 or doc["paragraphs"][0]["source"] != source:
            raise ValueError("Expected one intact source per report")
        paragraph = doc["paragraphs"][0]
        if paragraph.get("reference") is None or any(s in norm(source) for s in public):
            continue
        if any(seg.get("seen_as_sample") for seg in paragraph["segments"]):
            continue
        forms = Counter(normalized(t["target"]) for seg in paragraph["segments"] for t in seg.get("terms", [])
                        if t.get("target") and normalized(t["target"]))
        for form in forms:
            if form not in matches:
                rx = re.compile(r"(?<!\w)" + re.escape(form) + r"(?!\w)")
                matches[form] = {j for j, target in enumerate(targets) if rx.search(target)}
                patterns[form] = rx

        def hits(ids):
            return sum(n for form, n in forms.items() if not matches[form].isdisjoint(ids))

        selected = tuple(plan["relevant-history"])
        distance, controls = nearest_panels(selected, lengths, panels)
        arms = dict(relevant=selected, ordered=plan["history"], rotated=plans[(i + 1) % len(plans)]["relevant-history"],
                    all_examples=range(len(samples)))
        unguided, guided = [normalized(values[i]) for values in predictions]
        absent = {form for form in forms if not patterns[form].search(unguided)}
        appeared = {form for form in absent if patterns[form].search(guided)}
        for segment in paragraph["segments"]:
            reference = normalized(segment.get("reference") or "")
            for term in segment.get("terms", []):
                form = normalized(term.get("target") or "")
                if form not in absent or not patterns[form].search(reference):
                    continue
                cohorts = ["absent_unguided"]
                if form in appeared:
                    cohorts.append("appeared_with_published_history")
                for cohort in cohorts:
                    counts = opportunities[cohort]
                    counts["total"] += 1
                    for name in ("relevant", "ordered", "all_examples"):
                        counts[name] += not matches[form].isdisjoint(arms[name])
        rows.append(dict(total=sum(forms.values()), hits={**{k: hits(v) for k, v in arms.items()},
                         "size_control": mean(hits(v) for v in controls)}, distance=distance,
                         characters={k: sum(lengths[j] for j in v) for k, v in arms.items()},
                         pairs={k: len(v) for k, v in arms.items()}))
    if not rows:
        raise ValueError("No evaluable reports")
    stats = {}
    for k in rows[0]["hits"]:
        informative = [r for r in rows if r["total"]]
        diff = [100 * (r["hits"]["relevant"] - r["hits"][k]) / r["total"] for r in informative]
        stats[k] = dict(hits=sum(r["hits"][k] for r in rows), relevant_minus_arm_pp=mean(diff),
                        interval=interval(diff), informative_documents=len(informative),
                        wins=sum(x > 0 for x in diff), losses=sum(x < 0 for x in diff))
        if k != "size_control":
            stats[k].update(mean_characters=mean(r["characters"][k] for r in rows), mean_pairs=mean(r["pairs"][k] for r in rows))
    return dict(decisions_sha256=seal, documents=len(rows), annotations=sum(r["total"] for r in rows),
                distinct_relevant_panels=len({tuple(p["relevant-history"]) for p in plans}),
                mean_size_control_mismatch=mean(r["distance"] for r in rows), arms=stats,
                reference_supported_opportunities=opportunities)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(run(release_reader(args.cache, "zhen", args.fetch)), indent=2))
