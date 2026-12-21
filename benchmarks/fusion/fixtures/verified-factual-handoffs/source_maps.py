"""Join validated, disjoint source-indexed extraction responses without a writer."""

import json
import re
import unicodedata


def norm(text):
    return " ".join(
        re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold())
    )


def mentions(text, names):
    padded = f" {norm(text)} "
    return any(n and f" {n} " in padded for n in names)


def unique_object(pairs):
    value = {}
    for k, v in pairs:
        if k in value:
            raise ValueError("duplicate output key")
        value[k] = v
    return value


def join_shards(shards):
    owned = set()
    joined = {}
    for sources, answer in shards:
        if owned.intersection(sources):
            return None
        owned.update(sources)
        try:
            values = json.loads(answer, object_pairs_hook=unique_object)
        except ValueError:
            return None
        if not isinstance(values, dict) or not values.keys() <= sources.keys():
            return None
        for sid, value in values.items():
            if value is None:
                continue
            if not isinstance(value, str) or not mentions(sources[sid], {norm(value)}):
                return None
            joined[sid] = value
    return joined
