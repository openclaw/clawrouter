"""Grade four released WMT workflows on aligned, fresh Basque, Polish or English translations."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
from statistics import mean
import unicodedata

from replay import CHRF, fetch_missing, interval, load, realized


HERE = Path(__file__).resolve().parent


DATASETS = {"enpl": ("laniqo", ("mechanical-engineering", "medical")),
            "eseu": ("vicomtech", ("machine-tool", "railways")),
            "zhen": ("hkma", ("finance",))}
SYSTEMS = {
    "dictionary": ("cuni-ufal-gpt-56-sol-dict-llm", "cuni-ufal-gpt-56-sol-dict-llm"),
    "history": ("cuni-ufal-gpt-56-sol-e2e", "cuni-ufal-gpt-56-sol-e2e"),
    "hybrid": ("cuni-ufal-gpt-56-sol", "cuni-ufal-gpt-56-sol"),
    "claude": ("agentic-track2-opus-amazon-hyd", "agentic_track2_opus_amazon-hyd"),
}
COMPARISONS = [(k + "_sample", k + "_noterm") for k in SYSTEMS] + [
    ("history_sample", "dictionary_sample"), ("hybrid_sample", "history_sample"),
    ("hybrid_sample", "dictionary_sample"), ("hybrid_sample", "claude_sample"),
]


def norm(s):
    return " ".join(unicodedata.normalize("NFC", s).split())


def split_paragraphs(text, delimiter):
    return [text] if delimiter is None else text.split(delimiter)


def evaluate_domain(domain, pair, provider, read, patterns, systems=SYSTEMS):
    suffix = f"{domain}.{pair}.json"
    inputs = read("data/public/track2/text." + suffix)
    outputs = {key + "_" + mode: read(f"data/submissions/{folder}/track2/{submission}.{mode}.{suffix}")
               for key, (folder, submission) in systems.items() for mode in ("sample", "noterm")}
    gold = read(f"data/unified/{provider}.{domain}.{pair}.track2.json")
    delimiter = gold["paragraph_delimiter"]
    if delimiter == "" or gold["pair"] != pair or any(len(files) != len(inputs) for files in outputs.values()):
        raise ValueError("Unexpected release or incomplete output")
    rows = []
    misaligned = Counter()
    blanks = Counter()
    ungraded = 0
    for i, (source, document) in enumerate(zip(inputs, gold["documents"], strict=True)):
        paragraphs = document["paragraphs"]
        if split_paragraphs(source, delimiter) != [p["source"] for p in paragraphs]:
            raise ValueError("Document source differs from reference")
        trans = {k: split_paragraphs(docs[i], delimiter) for k, docs in outputs.items()}
        bad = [k for k, parts in trans.items() if len(parts) != len(paragraphs)]
        misaligned.update(bad)
        if bad:
            continue
        for key, parts in trans.items():
            blanks[key] += sum(bool(p["source"].strip()) and not t.strip() for p, t in zip(paragraphs, parts, strict=True))
        overlap = [any(s.get("seen_as_sample") for s in p.get("segments", [])) or
                   any(rx.search(norm(p["source"])) for rx in patterns) for p in paragraphs]
        kept = [j for j, (p, seen) in enumerate(zip(paragraphs, overlap)) if p.get("reference") is not None and not seen]
        if not kept:
            ungraded += 1
            continue
        ref = (delimiter or "").join(paragraphs[j]["reference"] for j in kept)
        grades = {}
        for key, parts in trans.items():
            text = (delimiter or "").join(parts[j] for j in kept)
            scores = [realized(paragraphs[j], parts[j]) for j in kept]
            grades[key] = dict(chrf=CHRF.sentence_score(text, [ref]).score, hits=sum(x for x, _ in scores),
                               total=sum(n for _, n in scores))
        rows.append(dict(doc_id=document["document_id"], domain=domain, novel=not any(overlap),
                         paragraphs=len(kept), grades=grades))
    alignment = dict(documents=len(inputs), no_fresh=ungraded, misaligned=dict(misaligned), blank_predictions=dict(blanks))
    if {"dictionary_noterm", "history_noterm", "hybrid_noterm"} <= outputs.keys():
        alignment["shared_gpt_baseline"] = outputs["dictionary_noterm"] == outputs["history_noterm"] == outputs["hybrid_noterm"]
    return rows, alignment


def summarize(rows):
    if not rows:
        return {"documents": 0, "paragraphs": 0}
    systems = {}
    pairs = {}
    for key in rows[0]["grades"]:
        grades = [r["grades"][key] for r in rows]
        systems[key] = dict(chrf=mean(g["chrf"] for g in grades), hits=sum(g["hits"] for g in grades),
                            total=sum(g["total"] for g in grades))
    for first, second in COMPARISONS:
        deltas = [r["grades"][first]["chrf"]-r["grades"][second]["chrf"] for r in rows]
        pairs[first + "_vs_" + second] = dict(delta=mean(deltas), interval=interval(deltas),
                                               wins=sum(d > 0 for d in deltas), losses=sum(d < 0 for d in deltas))
    return dict(documents=len(rows), paragraphs=sum(r["paragraphs"] for r in rows), systems=systems, paired=pairs)


def release_reader(cache, pair, fetch, *, extra_manifests=(), required=None):
    manifests = ("bitext-sources.json", "history-sources.json", "finance-sources.json", *extra_manifests)
    sources = {name: meta for manifest in manifests
               for name, meta in json.loads((HERE / manifest).read_bytes()).items() if "." + pair + "." in name}
    if required is not None:
        blobs = {sources[name]["blob"] for name in required}
        sources = {name: meta for name, meta in sources.items() if meta["blob"] in blobs}
    representatives = {}
    for name, meta in sources.items():
        if meta["blob"] not in representatives or (cache / name).is_file():
            representatives[meta["blob"]] = name
    if fetch:
        fetch_missing(cache, {n: sources[n] for n in representatives.values()})

    def read(name):
        return load(cache, representatives[sources[name]["blob"]], sources)

    return read


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("cache", type=Path)
    ap.add_argument("--pair", choices=DATASETS, default="enpl")
    ap.add_argument("--fetch", action="store_true", help="fetch missing release files for the selected language pair")
    cfg = ap.parse_args()
    provider, domains = DATASETS[cfg.pair]
    read = release_reader(cfg.cache, cfg.pair, cfg.fetch)
    examples = {norm(row[cfg.pair[:2]]) for d in domains for row in read(f"data/public/track2/sample.{d}.{cfg.pair}.json")}
    if "" in examples:
        raise ValueError("Empty public sample")
    patterns = [re.compile(r"(?<!\w)" + re.escape(s) + r"(?!\w)") for s in examples]
    pooled = []
    detail = {}
    for domain in domains:
        sample = read(f"data/public/track2/sample.{domain}.{cfg.pair}.json")
        payload = {"examples": [{"source": row[cfg.pair[:2]], "target": row[cfg.pair[2:]]} for row in sample],
                   "documents": read(f"data/public/track2/text.{domain}.{cfg.pair}.json")}
        history = json.loads(subprocess.check_output(["node", HERE / "history-check.mjs"],
                             input=json.dumps(payload), text=True))
        rows, alignment = evaluate_domain(domain, cfg.pair, provider, read, patterns)
        detail[domain] = dict(alignment=alignment, request_history=history, all=summarize(rows), no_sample=summarize([r for r in rows if r["novel"]]))
        pooled.extend(rows)
    print(json.dumps(dict(domains=detail, all=summarize(pooled), no_sample=summarize([r for r in pooled if r["novel"]])), indent=2))


if __name__ == "__main__":
    main()
