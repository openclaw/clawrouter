"""Compare published Qwen/Latxa, GPT and Claude workflows on both WMT26 Basque domains."""
import argparse
from pathlib import Path
import json
import re
from statistics import mean

from history import DATASETS, SYSTEMS, evaluate_domain, norm, release_reader, split_paragraphs
from replay import CHRF, interval

PAIR = "eseu"
PROVIDER, DOMAINS = DATASETS[PAIR]
WORKFLOWS = {"star": ("star-mt", "star-mt"), "history": SYSTEMS["history"], "claude": SYSTEMS["claude"]}
CONTROLS = ("history_sample", "history_noterm", "claude_sample", "star_noterm")


def files(domain):
    suffix = f"{domain}.{PAIR}.json"
    return {**{f"{name}_{mode}": f"data/submissions/{folder}/track2/{prefix}.{mode}.{suffix}"
               for name, (folder, prefix) in WORKFLOWS.items() for mode in ("sample", "noterm")},
            "samples": "data/public/track2/sample." + suffix,
            "sources": "data/public/track2/text." + suffix,
            "reference": f"data/unified/{PROVIDER}.{domain}.{PAIR}.track2.json"}


def scores(rows):
    if not rows:
        return dict(documents=0, paragraphs=0)
    arms = ("star_sample", *CONTROLS)
    grades = {name: [row["grades"][name]["chrf"] for row in rows] for name in arms}
    pairs = {}
    for name in CONTROLS:
        deltas = [a - b for a, b in zip(grades["star_sample"], grades[name], strict=True)]
        pairs["star_sample-" + name] = dict(delta=round(mean(deltas), 3), interval=interval(deltas),
                                            wins=sum(d > 0 for d in deltas), losses=sum(d < 0 for d in deltas))
    return dict(documents=len(rows), paragraphs=sum(row["paragraphs"] for row in rows),
                scores={name: round(mean(values), 3) for name, values in grades.items()}, paired=pairs)


def full_reference_rows(reference, arms):
    documents = reference["documents"]
    if any(len(values) != len(documents) for values in arms.values()):
        raise ValueError("A system did not submit exactly one output per document")
    rows = []
    for i, document in enumerate(documents):
        paragraphs = document["paragraphs"]
        if any(p.get("reference") is None for p in paragraphs):
            continue
        text = (reference["paragraph_delimiter"] or "").join(p["reference"] for p in paragraphs)
        grades = {name: dict(chrf=CHRF.sentence_score(values[i], [text]).score) for name, values in arms.items()}
        rows.append(dict(paragraphs=len(paragraphs), grades=grades))
    return rows


def run(cache, fetch=False):
    inputs = {domain: files(domain) for domain in DOMAINS}
    required = {path for names in inputs.values() for path in names.values()}
    read = release_reader(cache, PAIR, fetch, extra_manifests=("star-sources.json",), required=required)
    references = {domain: read(names["reference"]) for domain, names in inputs.items()}
    seeds = set()
    for domain, names in inputs.items():
        delimiter = references[domain]["paragraph_delimiter"]
        for row in read(names["samples"]):
            source = row["es"]
            seeds.update(norm(text) for text in (source, *split_paragraphs(source, delimiter)) if text.strip())
    patterns = [re.compile(r"(?<!\w)" + re.escape(seed) + r"(?!\w)", re.I) for seed in seeds]
    detail = {}
    fresh = []
    full = []
    for domain, names in inputs.items():
        rows, alignment = evaluate_domain(domain, PAIR, PROVIDER, read, patterns, WORKFLOWS)
        arms = {name: read(names[name]) for name in ("star_sample", *CONTROLS)}
        complete = full_reference_rows(references[domain], arms)
        detail[domain] = dict(alignment=alignment, fresh=scores(rows), full=scores(complete))
        fresh.extend(rows)
        full.extend(complete)
    return dict(domains=detail, fresh=scores(fresh), wholly_sample_free=scores([r for r in fresh if r["novel"]]),
                full=scores(full))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="fetch missing pinned inputs for this comparison")
    args = parser.parse_args()
    print(json.dumps(run(args.cache, args.fetch), indent=2))
