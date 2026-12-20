"""Replay direct history versus extracted evidence on the WMT26 Chinese–English finance release."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import mean
import unicodedata

from history import HERE, norm, release_reader
from replay import CHRF, fetch_missing, interval, load, realized

AUTHOR_REVISION = "0f765b025e526dc3a26c345ccf4f536bb20bbf3b"
SOURCE = "data/public/track2/text.finance.zhen.json"
GOLD = "data/unified/hkma.finance.zhen.track2.json"
ALIGNED = "dicts/aligned/sample.finance.zhen.json"
VARIANTS = {
    "gemini-25-flash": ("e2e", "e2e-full-history", "dict-llm", "dict-nonllm", "hybrid-llm", "hybrid-nonllm"),
    "gpt-56-sol": ("e2e", "dict-llm", "hybrid-llm"),
}
CONTRASTS = [
    ("gemini-25-flash/e2e", "gemini-25-flash/e2e-full-history"),
    ("gemini-25-flash/e2e", "gemini-25-flash/noterm"),
    ("gemini-25-flash/dict-llm", "gemini-25-flash/dict-nonllm"),
    ("gemini-25-flash/hybrid-llm", "gemini-25-flash/hybrid-nonllm"),
    ("gemini-25-flash/dict-llm", "gemini-25-flash/e2e"),
    ("gemini-25-flash/hybrid-llm", "gemini-25-flash/e2e"),
    ("gemini-25-flash/hybrid-nonllm", "gemini-25-flash/e2e"),
    ("gpt-56-sol/e2e", "gpt-56-sol/noterm"),
    ("gpt-56-sol/dict-llm", "gpt-56-sol/e2e"),
    ("gpt-56-sol/hybrid-llm", "gpt-56-sol/e2e"),
    ("gpt-56-sol/e2e", "gemini-25-flash/e2e"),
]


def author_reader(cache, fetch):
    manifest = json.loads((HERE / "finance-author-sources.json").read_text())
    official = json.loads((HERE / "finance-sources.json").read_text())
    author_cache = cache / "cuni-ufal"
    # The organizer already hosts the very same GPT output blobs. Reuse them if present.
    locations = {m["blob"]: (cache, name, official) for name, m in official.items() if (cache / name).is_file()}
    missing = {}
    for name, meta in manifest.items():
        blob = meta["blob"]
        if blob not in locations or (author_cache / name).is_file():
            locations[blob] = author_cache, name, manifest
    for root, name, _ in locations.values():
        if root == author_cache:
            missing[name] = dict(manifest[name], revision=AUTHOR_REVISION)
    if fetch:
        fetch_missing(author_cache, missing, repository="ampapacek/wmt26-terminology-mt")

    def read(name):
        root, canonical, sources = locations[manifest[name]["blob"]]
        return load(root, canonical, sources)
    return read


def submissions(read):
    arms = {}
    for model, variants in VARIANTS.items():
        for variant in variants:
            prefix = f"cuni-ufal-{model}-{variant}"
            stem = f"submissions/{prefix}/track2/{prefix}"
            arms[f"{model}/{variant}"] = read(stem + ".sample.finance.zhen.json")
            baseline = read(stem + ".noterm.finance.zhen.json")
            if arms.setdefault(f"{model}/noterm", baseline) != baseline:
                raise ValueError("Expected one common no-evidence baseline per model")
    return arms


def han(character):
    return unicodedata.name(character, "").startswith(("CJK UNIFIED IDEOGRAPH", "CJK COMPATIBILITY IDEOGRAPH"))


def wrong_script(text):
    letters = [c for c in text if c.isalpha()]
    return bool(letters) and sum(map(han, letters)) > len(letters) / 2


def paired_contrast(rows, first, second):
    ds = [r["grades"][first]["chrf"] - r["grades"][second]["chrf"] for r in rows]
    if not ds:
        return {"documents": 0}
    return dict(documents=len(ds), delta=round(mean(ds), 3), interval=interval(ds),
                wins=sum(x > 0 for x in ds), losses=sum(x < 0 for x in ds))


def summary(rows):
    if not rows:
        return {"documents": 0}
    scores = {}
    for arm in rows[0]["grades"]:
        observations = [r["grades"][arm] for r in rows]
        scores[arm] = dict(chrf=round(mean(v["chrf"] for v in observations), 3),
                           term_hits=sum(v["hits"] for v in observations),
                           blank=sum(v["blank"] for v in observations),
                           wrong_script=sum(v["wrong_script"] for v in observations))
    contrasts = {}
    for first, second in CONTRASTS:
        contrasts[f"{first} minus {second}"] = paired_contrast(rows, first, second)
    return dict(documents=len(rows), term_occurrences=sum(r["terms"] for r in rows), scores=scores, paired=contrasts)


def evaluate(cache, fetch=False):
    official = release_reader(cache, "zhen", fetch, required=[SOURCE, GOLD])
    source, gold = official(SOURCE), official(GOLD)
    if gold["pair"] != "zhen" or gold["paragraph_delimiter"] is not None:
        raise ValueError("Unexpected finance release")
    read = author_reader(cache, fetch)
    aligned = read(ALIGNED)
    examples = {norm(row["zh"]) for row in aligned if any(c.isalnum() for c in row["zh"])}
    long_examples = {s for s in examples if sum(map(han, s)) >= 20}
    arms = submissions(read)
    if any(len(values) != len(source) for values in arms.values()):
        raise ValueError("Incomplete submission")
    matched = Counter()
    rows = []
    for i, (text, document) in enumerate(zip(source, gold["documents"], strict=True)):
        paragraphs = document["paragraphs"]
        if len(paragraphs) != 1 or paragraphs[0]["source"] != text or not paragraphs[0].get("reference"):
            raise ValueError("Unmatched document or missing reference")
        paragraph = paragraphs[0]
        normalized = norm(text)
        present = {s for s in examples if s in normalized}
        matched.update(present)
        grades = {}
        for name, translations in arms.items():
            prediction = translations[i]
            hits, total = realized(paragraph, prediction, target_field="target")
            grades[name] = dict(chrf=CHRF.sentence_score(prediction, [paragraph["reference"]]).score, hits=hits,
                                wrong_script=wrong_script(prediction), blank=not prediction.strip())
        rows.append(dict(id=document["document_id"], overlap=len(present), long_overlap=len(present & long_examples),
                         terms=total, grades=grades))
    ranked, full = "gemini-25-flash/e2e", "gemini-25-flash/e2e-full-history"
    usable = [r for r in rows if all(not r["grades"][arm]["wrong_script"] and not r["grades"][arm]["blank"]
                                     for arm in (ranked, full))]
    return dict(ranked_vs_full_nonblank_target_script=paired_contrast(usable, ranked, full),
                aligned_pairs=len(aligned), distinct_source_units=len(examples), reused_units=len(matched),
                reused_document_unit_pairs=matched.total(), documents_with_overlap=sum(bool(r["overlap"]) for r in rows),
                documents_with_long_overlap=sum(bool(r["long_overlap"]) for r in rows), all=summary(rows),
                no_aligned_overlap=summary([r for r in rows if not r["overlap"]]),
                no_long_overlap=summary([r for r in rows if not r["long_overlap"]]),
                no_wrong_script=summary([r for r in rows if not any(v["wrong_script"] for v in r["grades"].values())]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="retrieve missing pinned release blobs")
    args = parser.parse_args()
    print(json.dumps(evaluate(args.cache, args.fetch), indent=2))
