"""Measure normalized syntax and held/probe overlap without accessing model predictions."""

import argparse
import json
from pathlib import Path

import jmespath

from corpus import digest, encode
from delivery_probes import probes
from sdk_panel import frozen, manifest, walk

HELD = ("shape", "drift", "official")


def unmark(doc):
    if isinstance(doc, list):
        tag = doc[-1]
        if not isinstance(tag, dict) or len(tag) != 1:
            raise ValueError("unexpected list marker")
        field, pos = next(iter(tag.items()))
        clean = doc[:-1]
    else:
        field = next(reversed(doc))
        pos = doc[field]
        clean = {k: v for k, v in doc.items() if k != field}
    if (
        not field.rstrip("_") == "__clawrouter_query_probe"
        or not isinstance(pos, list)
        or len(pos) != 2
        or not all(type(i) is int for i in pos)
    ):
        raise ValueError("unexpected probe marker")
    return clean


def structure(tree):
    fields = {}
    # Nodes are owned by the JMESPath cache. Normalize a copy.
    copy = json.loads(json.dumps(tree))
    for n in walk(copy):
        if n["type"] == "field":
            n["value"] = fields.setdefault(n["value"], len(fields))
    return digest(copy)


def measure(rows):
    records = []
    for row in rows:
        compiled = jmespath.compile(row["expression"])
        near = {
            (encode(unmark(c["input"])), encode(c["expected"]))
            for c in probes(compiled, row["public"][0]["input"])
        }
        mask = {
            group: "".join(
                "0" if (encode(c["input"]), encode(c["expected"])) in near else "1"
                for c in row[group]
            )
            for group in HELD
        }
        records.append(
            {"id": row["id"], "structure": structure(compiled.parsed), "keep": mask}
        )
    return {"panel": digest(manifest(rows)), "rows": records}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("sdk", type=Path)
    a = p.parse_args()
    print(json.dumps(measure(frozen(a.sdk)), separators=(",", ":")))
