"""Compare source-only and peer-assisted edits of literal numbers in released translations."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
from statistics import mean

from history import DATASETS, SYSTEMS, release_reader, split_paragraphs
from replay import CHRF

DOMAINS = {"eseu": ("machine-tool", "railways"), "enpl": ("mechanical-engineering",), "zhen": ("finance",)}
NUMBER = re.compile(r"[0-9]+(?:[.,][0-9]+)*")
TOKEN = re.compile(r"[0-9]+(?:[.,][0-9]+)*|[^\W\d_]+", re.UNICODE)
ARMS = ("incumbent", "peer", "source_only", "local_peer", "swap")


def source_substitution(wanted, incumbent, actual):
    if len(wanted) != len(actual):
        return incumbent
    differences = [i for i, (a, b) in enumerate(zip(actual, wanted)) if a != b]
    if len(differences) != 1:
        return incumbent
    i, = differences
    if actual[i] in wanted:
        return incumbent
    span = list(NUMBER.finditer(incumbent))[i]
    return incumbent[:span.start()] + wanted[i] + incumbent[span.end():]


def word_slots(text):
    """Index adjacent words with either whitespace or one whitespace-delimited number between them."""
    tokens = list(TOKEN.finditer(text))
    slots = {}
    for i, left in enumerate(tokens):
        if not left.group().isalpha() or i + 1 >= len(tokens):
            continue
        mid = tokens[i + 1]
        numeric = NUMBER.fullmatch(mid.group()) is not None
        if numeric and i + 2 >= len(tokens):
            continue
        right = tokens[i + 2] if numeric else mid
        if not right.group().isalpha():
            continue
        gap = text[left.end():right.start()]
        if numeric:
            if not text[left.end():mid.start()].isspace() or not text[mid.end():right.start()].isspace():
                continue
        elif not gap.isspace():
            continue
        key = (left.group(), right.group())
        slots.setdefault(key, []).append((left.end(), right.start(), mid.group() if numeric else None, gap))
    return slots


def local_edit(wanted, incumbent, peer):
    if abs(len(wanted) - len(NUMBER.findall(incumbent))) > 1:
        return incumbent
    first, second = word_slots(incumbent), word_slots(peer)
    candidates = set()
    for key in first.keys() & second.keys():
        if len(first[key]) != 1 or len(second[key]) != 1:
            continue
        start, end, old, gap = first[key][0]
        _, _, new, peer_gap = second[key][0]
        if new is None or old == new or old in wanted:
            continue
        if old is not None:
            span = NUMBER.search(incumbent, start, end)
            candidate = incumbent[:span.start()] + new + incumbent[span.end():]
        elif gap == " " and peer_gap == f" {new} ":
            candidate = incumbent[:end] + new + " " + incumbent[end:]
        else:
            continue
        if NUMBER.findall(candidate) == wanted:
            candidates.add(candidate)
    return candidates.pop() if len(candidates) == 1 else incumbent


def predictions(source, incumbent, peer):
    wanted, actual = NUMBER.findall(source), NUMBER.findall(incumbent)
    results = dict(incumbent=incumbent, peer=peer, source_only=incumbent, local_peer=incumbent, swap=incumbent)
    if wanted and actual != wanted:
        results["source_only"] = source_substitution(wanted, incumbent, actual)
        if NUMBER.findall(peer) == wanted:
            results["swap"] = peer
            results["local_peer"] = local_edit(wanted, incumbent, peer)
    return results


def documents(cache, pair, domain, *, fetch=False):
    suffix = f"{domain}.{pair}.json"
    provider, _ = DATASETS[pair]
    public = f"data/public/track2/text.{suffix}"
    gold = f"data/unified/{provider}.{domain}.{pair}.track2.json"
    paths = []
    for system in ("history", "claude"):
        folder, name = SYSTEMS[system]
        paths.append(f"data/submissions/{folder}/track2/{name}.noterm.{suffix}")
    read = release_reader(cache, pair, fetch, required=[public, gold, *paths])
    release = read(gold)
    if release["pair"] != pair or release["domain"] != domain:
        raise ValueError("Unexpected reference release")
    delimiter = release["paragraph_delimiter"]
    for src, doc, gpt, opus in zip(read(public), release["documents"], *map(read, paths), strict=True):
        parts, first, peer = [split_paragraphs(t, delimiter) for t in (src, gpt, opus)]
        if parts != [p["source"] for p in doc["paragraphs"]]:
            raise ValueError("Reference and public sources differ")
        if len(parts) != len(first) or len(parts) != len(peer):
            yield doc["document_id"], None
        else:
            refs = [p.get("reference") for p in doc["paragraphs"]]
            yield doc["document_id"], list(zip(parts, first, peer, refs, strict=True))


def evaluate(docs, reverse):
    counts = Counter()
    details = {arm: Counter() for arm in ARMS}
    scores = {arm: [] for arm in ARMS}
    changed_docs = Counter()
    for doc_id, rows in docs:
        counts["documents"] += 1
        if rows is None:
            counts["misaligned_documents"] += 1
            continue
        targets = {arm: [] for arm in ARMS}
        refs = []
        for src, a, b, ref in rows:
            if ref is None or not ref.strip():
                counts["ungraded_paragraphs"] += 1
                continue
            counts["paragraphs"] += 1
            first, peer = (b, a) if reverse else (a, b)
            candidates = predictions(src, first, peer)
            reference_numbers = NUMBER.findall(ref)
            number_case = bool(NUMBER.search(src) or reference_numbers)
            counts["number_cases"] += number_case
            base_match = NUMBER.findall(first) == reference_numbers
            refs.append(ref)
            for arm, output in candidates.items():
                targets[arm].append(output)
                match = NUMBER.findall(output) == reference_numbers
                d = details[arm]
                d["number_matches"] += int(number_case and match)
                if output == first:
                    continue
                d["changed"] += 1
                if number_case:
                    d["number_rescues"] += int(match and not base_match)
                    d["number_regressions"] += int(base_match and not match)
        if not refs:
            continue
        reference = "\n".join(refs)
        graded = {}
        for arm, parts in targets.items():
            text = "\n".join(parts)
            if text not in graded:
                graded[text] = CHRF.sentence_score(text, [reference]).score
            scores[arm].append(graded[text])
            if parts != targets["incumbent"]:
                changed_docs[arm] += 1
    result = {}
    for arm, values in scores.items():
        deltas = [a - b for a, b in zip(values, scores["incumbent"], strict=True)]
        result[arm] = dict(details[arm], chrf=round(mean(values), 5), delta=round(mean(deltas), 5),
                           improved_docs=sum(d > 0 for d in deltas), worsened_docs=sum(d < 0 for d in deltas),
                           changed_docs=changed_docs[arm])
    return dict(coverage=dict(counts), graded_documents=len(scores["incumbent"]), arms=result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="retrieve missing pinned organizer files")
    args = parser.parse_args()
    report = {}
    for pair, domains in DOMAINS.items():
        for domain in domains:
            docs = list(documents(args.cache, pair, domain, fetch=args.fetch))
            report[domain] = {name: evaluate(docs, rev) for name, rev in (("gpt_first", False), ("opus_first", True))}
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
