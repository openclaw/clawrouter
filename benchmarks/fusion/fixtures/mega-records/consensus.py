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


def assemble(fields, records):
    """Take a plurality among usable values; input reader order breaks ties."""
    if (not isinstance(fields, (tuple, list)) or not fields
            or any(not isinstance(k, str) or not k for k in fields)
            or len(set(fields)) != len(fields)):
        raise ValueError("expected unique field names")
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    request = json.load(sys.stdin, object_pairs_hook=distinct)
    print(json.dumps(assemble(request["fields"], request["records"]), ensure_ascii=False))
