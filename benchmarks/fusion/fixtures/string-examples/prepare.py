"""Split vetted public string-formatting examples into demonstrations, witnesses and queries."""

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "sheetxl-workbook-review"))
from source import source_file

RAW = (
    "https://raw.githubusercontent.com/SyGuS-Org/benchmarks/"
    "13c8deb68a873635879c9a69bc78caebd340f646/lib/PBE_SLIA_Track/from_2018/"
)
LITERAL = r'"(?:[^"]|"")*"'
CONSTRAINT = re.compile(
    r"\(constraint\s+\(=\s+\(f\s+((?:"
    + LITERAL
    + r"\s*)+)\)\s*("
    + LITERAL
    + r")\s*\)\s*\)"
)
ARG = r"\([A-Za-z_][A-Za-z0-9_-]*\s+String\)"
DECL = re.compile(r"\(synth-fun\s+f\s+\(((?:" + ARG + r"\s*)+)\)\s+String\b")


def encode(value):
    return json.dumps(
        value, ensure_ascii=True, separators=(",", ":"), sort_keys=True
    ).encode()


def digest(value):
    return hashlib.sha256(encode(value)).hexdigest()


def unpack(literal):
    # The ground examples in this collection use SMT doubled quotes.
    if "\\" in literal:
        raise ValueError("unsupported escaped literal")
    return literal[1:-1].replace('""', '"')


def examples(source):
    declaration = DECL.search(source)
    if declaration is None:
        raise ValueError("unsupported signature")
    arity = len(re.findall(ARG, declaration[1]))
    if not 1 <= arity <= 4:
        raise ValueError("unsupported arity")
    rows = {}
    for start in re.finditer(r"(?m)^[ \t]*(?=\(constraint\b)", source):
        match = CONSTRAINT.match(source, start.end())
        if match is None:
            raise ValueError("unsupported constraint")
        fields = tuple(unpack(token) for token in re.findall(LITERAL, match[1]))
        output = unpack(match[2])
        if len(fields) != arity:
            raise ValueError("incorrect argument count")
        if rows.setdefault(fields, output) != output:
            raise ValueError("conflicting examples")
    return rows


def split(stem, rows, *, allow_three=False):
    inputs = [x for x, y in rows.items() if all(len(v) <= 64 for v in (*x, y))]
    ordered = sorted(
        inputs, key=lambda x: digest(["format-witness-1", "split", stem, x])
    )
    if allow_three and len(ordered) < 3:
        raise ValueError("fewer than three usable examples")
    if not allow_three and len(ordered) < 4:
        raise ValueError("fewer than four usable examples")
    n_demo, n_witness = (3, 2) if len(ordered) >= 7 else (2, 1)
    if len(ordered) == 3:
        n_demo, n_witness = 1, 1
    demo = ordered[:n_demo]
    witness = ordered[n_demo : n_demo + n_witness]
    final = ordered[n_demo + n_witness : n_demo + n_witness + 2]
    combined = sorted(
        witness + final, key=lambda x: digest(["format-witness-1", "queries", stem, x])
    )

    def pairs(keys):
        return [{"input": k, "output": rows[k]} for k in keys]

    task = "fmt-" + digest(stem)[:16]
    category = (
        "phone"
        if stem.startswith("phone")
        else "institution"
        if stem.startswith("univ")
        else "bikes"
        if stem == "bikes"
        else "name"
    )
    public_input = {
        "id": task,
        "limited": {"examples": pairs(demo), "queries": combined},
        "all_labels": {"examples": pairs(demo + witness), "queries": final},
    }
    grading = {
        "id": task,
        "group": category,
        "unique": len(inputs),
        "witness_indexes": [combined.index(x) for x in witness],
        "final_indexes": [combined.index(x) for x in final],
        "witness": [rows[x] for x in witness],
        "final": [rows[x] for x in final],
    }
    return public_input, grading


def prepare(cache, destination):
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    sources = json.loads((HERE / "sources.json").read_bytes())
    seen, packets, labels = set(), [], []
    exclusions = Counter()
    for name in sorted(sources):
        source = source_file(cache, sources, name, "format", ".sl", RAW)
        try:
            rows = examples(source.read_text())
            key = digest(sorted(rows.items()))
            packet, truth = split(name.removesuffix("-long.sl"), rows)
        except ValueError as e:
            exclusions[str(e)] += 1
            continue
        if key in seen:
            exclusions["duplicate example map"] += 1
            continue
        seen.add(key)
        packets.append(packet)
        labels.append(truth)
    assert len({r["id"] for r in labels}) == len(packets)
    return save(destination, sources, packets, labels, exclusions)


def save(destination, sources, packets, labels, exclusions):
    destination.mkdir(parents=True, mode=0o700, exist_ok=True)
    pins = {
        "sources": len(sources),
        "cases": len(packets),
        "exclusions": dict(exclusions),
    }
    for key, value in (("visible", packets), ("labels", labels)):
        raw = encode(value)
        path = destination / (key + ".json")
        if path.exists():
            assert path.read_bytes() == raw
        else:
            with path.open("xb") as f:
                f.write(raw)
        pins[key] = hashlib.sha256(raw).hexdigest()
    return pins


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("destination", type=Path)
    a = p.parse_args()
    print(json.dumps(prepare(a.cache, a.destination), indent=2))
