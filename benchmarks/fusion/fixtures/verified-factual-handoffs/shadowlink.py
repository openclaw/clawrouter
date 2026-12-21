"""Join the pinned ShadowLink excerpts to their archived retrieval scores."""

import json
import math
import re
import unicodedata
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass
from urllib.parse import unquote

from qampari import hashed
from source_maps import unique_object
from synthesize import receipt_digest

PINS = {
    "Top.json": "7e1d58fc4835b4a4b517af955b2a62321df74aceadcccb4a03a30260bf674233",
    "Shadow.json": "0f8194042033caaf5620329d7db61113e6fa68275bd7d2bb128cbf3b9becacab",
    "ves.zip": "463a628a863b61382b560bda594201c790c588b9432eacc195d572c89ba64e52",
}
MEMBER = "shadowlink-ves-disambiguation/data/shadowlink_state_full.jsonl"
FIELDS = ["vsm", "tvsm", "sim", "vrank"]
URI = "http://dbpedia.org/resource/"
MARKUP = re.compile(r"https?://|www\.|</?[a-z][^>]*>|\[\[|\]\]", re.IGNORECASE)


def norm(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def title(uri):
    if not uri.startswith(URI) or uri == URI:
        raise ValueError("invalid candidate URI")
    return unquote(uri[len(URI) :]).replace("_", " ")


@dataclass(frozen=True)
class Case:
    name: str
    kind: str
    before: str
    mention: str
    after: str
    options: tuple
    scores: dict
    gold: str


def make_case(kind, raw, scored):
    text = raw["example"]
    start, length = raw["span"]
    if not (0 <= start < start + length <= len(text)) or MARKUP.search(text):
        return None
    mention = text[start : start + length]
    if norm(mention) != norm(raw["entity_space_name"]):
        return None
    scores = scored["scores"]
    if scored["score_order"] != FIELDS or scored["ncand"] < len(scores):
        raise ValueError("invalid score schema")
    if any(
        len(v) != 4 or not all(math.isfinite(n) for n in v) for v in scores.values()
    ):
        raise ValueError("invalid score vector")
    gold = scored["gold"]
    if gold not in scores or norm(title(gold)) != norm(raw["entity_name"]):
        return None
    name = raw["entity_space_name"]
    options = tuple(sorted(scores, key=lambda u: hashed("shadowlink-choice", name, u)))
    if len({norm(title(u)) for u in options}) != len(options):
        return None
    return Case(
        name, kind, text[:start], mention, text[start + length :], options, scores, gold
    )


def select(cache, *, sizes=range(2, 13), exclude=()):
    for filename, digest in PINS.items():
        if receipt_digest(cache / filename) != digest:
            raise ValueError(f"source checksum mismatch: {filename}")
    with zipfile.ZipFile(cache / "ves.zip") as archive, archive.open(MEMBER) as stream:
        archive_rows = [
            json.loads(line, object_pairs_hook=unique_object) for line in stream
        ]
    by_key = {r["key"]: r for r in archive_rows}
    if len(by_key) != len(archive_rows):
        raise ValueError("duplicate score keys")
    counts = Counter(
        archive_rows=len(archive_rows),
        archive_skips=sum(bool(r.get("skip")) for r in archive_rows),
    )
    groups = defaultdict(list)
    for kind in ("Top", "Shadow"):
        for raw in json.loads((cache / (kind + ".json")).read_bytes()):
            counts["source_rows"] += 1
            name = raw["entity_space_name"]
            record = by_key.get(f"{kind}|{name}|{raw['wiki_id']}")
            case = None
            if record is None:
                counts["missing_score_rows"] += 1
            elif not record.get("skip"):
                case = make_case(kind, raw, record)
                if case is None:
                    counts["invalid_join_or_context_rows"] += 1
            groups[name].append(case)
    kept = []
    used_titles = {u for pair in exclude for u in pair[0].options}
    used_text = {norm(c.before + c.mention + c.after) for pair in exclude for c in pair}
    for name in sorted(groups, key=lambda n: hashed("shadowlink-fusion-1", n)):
        pair = groups[name]
        if (
            len(pair) != 2
            or any(c is None for c in pair)
            or {c.kind for c in pair} != {"Top", "Shadow"}
        ):
            counts["incomplete_groups"] += 1
            continue
        a, b = pair
        if a.options != b.options or len(a.options) not in sizes or a.gold == b.gold:
            counts["incompatible_groups"] += 1
            continue
        excerpts = {norm(c.before + c.mention + c.after) for c in pair}
        if (
            len(excerpts) != 2
            or excerpts & used_text
            or used_titles.intersection(a.options)
        ):
            counts["overlapping_groups"] += 1
            continue
        used_titles.update(a.options)
        used_text.update(excerpts)
        kept.append(pair)
    counts["eligible_groups"] = len(kept)
    if len(kept) < 48:
        raise ValueError("insufficient independent groups")
    return kept, dict(counts)
