"""Combine independent scalar fields of structured model responses."""
import argparse
import json
import math
import sys
import unicodedata
from collections import Counter


def distinct(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("duplicate record key")
    return value


def normalize(value):
    if type(value) in (float, int):
        if isinstance(value, float) and not math.isfinite(value):
            return None
        value = str(value)
    if not isinstance(value, str):
        return None
    return " ".join(unicodedata.normalize("NFC", value).casefold().split())


def check_fields(fields):
    if (not isinstance(fields, (tuple, list)) or not fields
            or any(not isinstance(k, str) or not k for k in fields)
            or len(set(fields)) != len(fields)):
        raise ValueError("expected unique field names")


def assemble(fields, records):
    """Take a plurality among usable values; input reader order breaks ties."""
    check_fields(fields)
    if not isinstance(records, (tuple, list)) or not records or not all(isinstance(r, dict) for r in records):
        raise ValueError("expected a nonempty ordered list of records")
    result, sources = {}, {}
    for field in fields:
        votes = [(i, normalize(row.get(field))) for i, row in enumerate(records)]
        counts = Counter(value for _, value in votes if value is not None)
        if counts:
            winner = max(counts, key=counts.get)
            source = next(i for i, value in votes if value == winner)
            result[field] = records[source][field]
            sources[field] = source
    return {"record": result, "sources": sources}


def whole_record(fields, records):
    """Return the single reader with the most supported fields across its peers."""
    canonical = [{k: normalize(r.get(k)) for k in fields} for r in records]
    def support(i):
        return sum(a is not None and a == other[k] for k, a in canonical[i].items()
                   for j, other in enumerate(canonical) if i != j)
    source = max(range(len(records)), key=support)
    available = [k for k, v in canonical[source].items() if v is not None]
    return {"record": {k: records[source][k] for k in available}, "sources": dict.fromkeys(available, source)}


def read_record(fields, readers, *, policy="plurality"):
    """Call up to three readers for a field vote or to fill missing values in order."""
    check_fields(fields)
    if len(readers) != 3 or not all(callable(reader) for reader in readers):
        raise ValueError("expected three ordered reader callbacks")
    if policy not in ("plurality", "whole", "fill", "corroborated"):
        raise ValueError("unknown record policy")
    records = []
    for reader in readers:
        row = reader()
        if not isinstance(row, dict):
            raise ValueError("reader must return a record")
        records.append(row)
        if policy == "fill":
            if all(any(normalize(r.get(k)) is not None for r in records) for k in fields):
                break
        elif len(records) == 2 and all(normalize(row.get(k)) is not None
                                       and normalize(row[k]) == normalize(records[0].get(k)) for k in fields):
            break
    if policy == "corroborated":
        source = 0
        if len(records) == 3 and all(normalize(records[1].get(k)) is not None and
                                     normalize(records[1][k]) == normalize(records[2].get(k)) for k in fields):
            source = 1
        row = records[source]
        available = {k: row[k] for k in fields if normalize(row.get(k)) is not None}
        result = {"record": available, "sources": dict.fromkeys(available, source)}
    elif policy == "plurality":
        result = assemble(fields, records)
    elif policy == "whole":
        result = whole_record(fields, records)
    else:
        sources = {}
        for i, row in enumerate(records):
            for k in fields:
                if normalize(row.get(k)) is not None:
                    sources.setdefault(k, i)
        result = {"record": {k: records[i][k] for k, i in sources.items()}, "sources": sources}
    return {**result, "calls": len(records)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    request = json.load(sys.stdin, object_pairs_hook=distinct)
    print(json.dumps(assemble(request["fields"], request["records"]), ensure_ascii=False))
