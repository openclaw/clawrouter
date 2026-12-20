"""Replay budgeted translation requests through the shared adviser history projection."""
import argparse
import json
from pathlib import Path
import re
import subprocess

from history import HERE, release_reader
from replay import normalized


def run(cache, fetch):
    read = release_reader(cache, "zhen", fetch)
    samples = read("data/public/track2/sample.finance.zhen.json")
    examples = [dict(source=e["zh"], target=e["en"]) for e in samples]
    sources = read("data/public/track2/text.finance.zhen.json")
    payload = dict(examples=examples, documents=sources, adviserMaxInputChars=24_000)
    rows = json.loads(subprocess.check_output(["node", HERE / "adviser-context.mjs"],
                      input=json.dumps(payload), text=True))
    gold = read("data/unified/hkma.finance.zhen.track2.json")
    targets = [normalized(e["target"]) for e in examples]
    witnesses = {}
    modes = {}
    annotations = 0
    for row, source, document in zip(rows, sources, gold["documents"], strict=True):
        if len(document["paragraphs"]) != 1 or document["paragraphs"][0]["source"] != source:
            raise ValueError("Incompatible finance source")
        labels = [normalized(t["target"]) for s in document["paragraphs"][0]["segments"] for t in s.get("terms", [])
                  if t.get("target") and normalized(t["target"])]
        annotations += len(labels)
        for term in set(labels) - witnesses.keys():
            rx = re.compile(r"(?<!\w)" + re.escape(term) + r"(?!\w)")
            witnesses[term] = {i for i, target in enumerate(targets) if rx.search(target)}
        for mode, plan in row.items():
            totals = modes.setdefault(mode, dict(source=0, instruction=0, conversation=0, client_pairs=0, adviser_pairs=0,
                                                  client_hits=0, adviser_hits=0))
            for check in ("source", "instruction", "conversation"):
                totals[check] += plan[check]
            for leg in ("client", "adviser"):
                totals[leg + "_pairs"] += len(plan[leg])
                totals[leg + "_hits"] += sum(not witnesses[t].isdisjoint(plan[leg]) for t in labels)
    return dict(documents=len(rows), annotated_occurrences=annotations, modes=modes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(run(args.cache, args.fetch), indent=2))
