"""Qualify unseen, source-named formatting tasks for a paired intent comparison."""

import argparse
import json
import re
from collections import Counter
from hashlib import sha256
from pathlib import Path

from prepare import HERE, RAW, digest, examples, save, source_file, split

TRANSFER_RAW = RAW.replace("/from_2018/", "/euphony/")


def prepare(cache, destination):
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    prior = json.loads((HERE / "sources.json").read_bytes())
    seen_rows, seen_maps = set(), set()
    for name in prior:
        rows = examples(
            source_file(cache, prior, name, "format", ".sl", RAW).read_text()
        )
        seen_rows.update(rows.items())
        seen_maps.add(digest(sorted(rows.items())))
    sources = json.loads((HERE / "intent-sources.json").read_bytes())
    packets, labels, exclusions = [], [], Counter()
    ordered = sorted(
        sources,
        key=lambda n: sha256(("format-intent-transfer-1/" + n).encode()).digest(),
    )
    for name in ordered:
        raw = source_file(
            cache, sources, name, "format", ".sl", TRANSFER_RAW
        ).read_text()
        try:
            rows = examples(raw)
            stem = name.removesuffix(".sl")
            packet, truth = split(stem, rows, allow_three=True)
        except ValueError as e:
            exclusions[str(e)] += 1
            continue
        signature = digest(sorted(rows.items()))
        if signature in seen_maps:
            exclusions["duplicate example map"] += 1
            continue
        if seen_rows.intersection(rows.items()):
            exclusions["overlapping input/output pair"] += 1
            continue
        packet["title"] = re.sub(r"_\d+$", "", stem).replace("-", " ")
        truth["group"] = stem.split("-")[0]
        packets.append(packet)
        labels.append(truth)
        seen_maps.add(signature)
        seen_rows.update(rows.items())
        if len(packets) == 24:
            break
    return save(destination, sources, packets, labels, exclusions)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("destination", type=Path)
    a = p.parse_args()
    print(json.dumps(prepare(a.cache, a.destination), indent=2))
