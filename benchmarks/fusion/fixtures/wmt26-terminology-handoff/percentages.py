"""Test a percentage-triggered handoff on original WMT26 Chinese-to-English finance workflows."""
import argparse
from collections import Counter
import hashlib
import json
import re
from statistics import mean
import unicodedata
from pathlib import Path

from history import SYSTEMS, norm, release_reader
from replay import CHRF, interval


NUMBER = r"(?P<value>[+-]?(?:[0-9]*\.[0-9]+|[0-9]+))\s*"
PRINTED = {False: re.compile(NUMBER + "%"), True: re.compile(NUMBER + r"(?:%|per\s*cent\b)", re.I)}
RANGE_LEFT = re.compile(r"[0-9%]\s*[-~–—]\s*$")
RANGE_RIGHT = re.compile(r"^\s*[-~–—]\s*[+-]?(?:[0-9]|\.[0-9])")
SUFFIX = "finance.zhen.json"


def percentages(text, english):
    text = unicodedata.normalize("NFKC", text).replace("−", "-")
    values = Counter()
    for match in PRINTED[english].finditer(text):
        left, right = text[:match.start()], text[match.end():]
        raw = match["value"]
        if (re.search(r"[a-zA-Z0-9_./+\-~–—]$|[0-9],$", left) or RANGE_LEFT.search(left)
                or RANGE_RIGHT.search(right) or re.search(r"[0-9][ \t]+$", left)):
            return None
        if raw.startswith(("-", "+")) and re.search(r"[0-9%]\s*$", left):
            return None
        whole, _, decimals = raw.lstrip("+-").partition(".")
        value = whole.lstrip("0") or "0"
        if decimals.rstrip("0"):
            value += "." + decimals.rstrip("0")
        if raw.startswith("-") and value != "0":
            value = "-" + value
        values[value] += 1
    return values


def decision(source, first, peer):
    if not source or first is None or first == source:
        return {"request": False, "switch": False}
    return {"request": True, "switch": peer == source}


def prepare(read):
    sources = read("data/public/track2/text." + SUFFIX)
    samples = [norm(ex["zh"]) for ex in read("data/public/track2/sample." + SUFFIX)]
    if any(not source for source in samples):
        raise ValueError("Empty source example")
    outputs = {}
    for name in ("history", "claude"):
        folder, system = SYSTEMS[name]
        outputs[name] = read(f"data/submissions/{folder}/track2/{system}.sample.{SUFFIX}")
    docs = []
    for src, gpt, claude in zip(sources, outputs["history"], outputs["claude"], strict=True):
        source = percentages(src, False)
        values = {"gpt": percentages(gpt, True), "claude": percentages(claude, True)}
        choices = {k: decision(source, values[k], values[peer]) for k, peer in (("gpt", "claude"), ("claude", "gpt"))}
        docs.append(dict(source=src, public_overlap=any(s in norm(src) for s in samples), percentages=source,
                         text={"gpt": gpt, "claude": claude}, values=values, choices=choices))
    return docs


def summarize(rows, first, peer):
    result = {}
    for name in ("fixed", "strict", "whole_peer_on_trigger", "fixed_peer"):
        scores = []
        for row in rows:
            choice = row["choices"][first]
            switch = (name == "fixed_peer" or name == "strict" and choice["switch"]
                      or name == "whole_peer_on_trigger" and choice["request"])
            scores.append(row["scores"][peer if switch else first])
        delta = [s - r["scores"][first] for s, r in zip(scores, rows, strict=True)]
        result[name] = dict(chrf=mean(scores), delta=mean(delta), interval=interval(delta),
                            wins=sum(v > 0 for v in delta), losses=sum(v < 0 for v in delta))
    changed = [r for r in rows if r["choices"][first]["switch"]]
    return dict(extra_workflow_outputs=sum(r["choices"][first]["request"] for r in rows),
                switched=len(changed), agreement_with_reference_on_switches={
                    k: sum(r["reference_values"] is not None and r["reference_values"] == r["values"][k] for r in changed)
                    for k in (first, peer)},
                ambiguous_reference_on_switches=sum(r["reference_values"] is None for r in changed), policies=result)


def run(read):
    docs = prepare(read)
    seal = hashlib.sha256(json.dumps([d["choices"] for d in docs], sort_keys=True).encode()).hexdigest()
    annotated = read("data/unified/hkma.finance.zhen.track2.json")
    if annotated["pair"] != "zhen" or annotated["paragraph_delimiter"] is not None:
        raise ValueError("Expected one intact finance passage per document")
    rows = []
    for doc, gold in zip(docs, annotated["documents"], strict=True):
        paragraphs = gold["paragraphs"]
        if len(paragraphs) != 1 or paragraphs[0]["source"] != doc["source"]:
            raise ValueError("Finance source or single-passage alignment differs")
        p = paragraphs[0]
        if p.get("reference") is None or doc["public_overlap"] or any(s.get("seen_as_sample") for s in p.get("segments", [])):
            continue
        scores = {k: CHRF.sentence_score(text, [p["reference"]]).score for k, text in doc["text"].items()}
        rows.append(dict(**doc, scores=scores, reference_values=percentages(p["reference"], True)))
    if not rows:
        raise ValueError("No fresh reference-covered documents")
    return dict(decisions_sha256=seal, documents=len(docs), evaluated=len(rows),
                eligible_source=sum(bool(r["percentages"]) for r in rows),
                ambiguous_source=sum(r["percentages"] is None for r in rows),
                gpt_first=summarize(rows, "gpt", "claude"), claude_first=summarize(rows, "claude", "gpt"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(run(release_reader(args.cache, "zhen", args.fetch)), indent=2))
