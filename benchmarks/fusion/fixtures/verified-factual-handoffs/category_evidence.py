"""Collect exact-title Wikipedia categories for the last paired ShadowLink panel."""

import argparse
import json
import re
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

from lexical_handoff_transfer import plans_for
from shadowlink import norm, select, title

SNAPSHOT = Path(__file__).with_name("entity-category-snapshot.json")
API = "https://en.wikipedia.org/w/api.php"
STOP = {
    "also",
    "and",
    "are",
    "for",
    "from",
    "her",
    "his",
    "into",
    "its",
    "that",
    "the",
    "their",
    "this",
    "was",
    "were",
    "with",
}
MAINTENANCE = re.compile(
    r"^(?:Articles? (?:with|using|needing|containing)|Wikipedia |Pages (?:with|using)|"
    r"Use (?:dmy|mdy) dates|All stub articles|CS1 )",
    re.IGNORECASE,
)


def cohort(cache):
    small, _ = select(cache)
    wide, _ = select(cache, sizes=range(13, 31), exclude=small)
    old = small + wide[:144]
    rest, _ = select(cache, sizes=range(13, 81), exclude=old)
    prior = [c for pair in old + rest[:96] for c in pair]
    cases = [c for pair in rest[96:] for c in pair]
    names = Counter(c.name for c in cases)
    texts = {norm(c.before + c.mention + c.after) for c in cases}
    if (
        len(names) != 33
        or set(names.values()) != {2}
        or len(texts) != 66
        or set(names) & {c.name for c in prior}
        or texts & {norm(c.before + c.mention + c.after) for c in prior}
    ):
        raise ValueError("unexpected or overlapping category cohort")
    return cases


def menu(case):
    packet, stages = plans_for(case)["lexical_width"]
    ids = list(stages[0][1].values())
    return {
        **{k: packet[k] for k in ("before", "mention", "after", "preferred")},
        "candidates": [{"id": uri, "title": title(uri)} for uri in ids],
    }


def eligible(name):
    return 0 < len(name) <= 64 and not MAINTENANCE.search(name)


def fetch_batch(titles):
    pages = {}
    continuation = {}
    while True:
        params = {
            "action": "query",
            "format": "json",
            "formatversion": 2,
            "prop": "info|categories",
            "titles": "|".join(titles),
            "clshow": "!hidden",
            "cllimit": "max",
            **continuation,
        }
        request = urllib.request.Request(
            API + "?" + urllib.parse.urlencode(params),
            headers={
                "User-Agent": "ClawRouter research (https://github.com/openclaw/clawrouter)"
            },
        )
        with urllib.request.urlopen(request, timeout=45) as response:
            result = json.load(response)
        for page in result["query"]["pages"]:
            name = page["title"]
            if (
                name not in titles
                or page.get("missing")
                or page.get("redirect")
                or page["ns"] != 0
            ):
                continue
            info = pages.setdefault(
                name,
                {
                    "page": page["pageid"],
                    "revision": page["lastrevid"],
                    "categories": set(),
                },
            )
            if (info["page"], info["revision"]) != (page["pageid"], page["lastrevid"]):
                raise ValueError("category source changed during pagination")
            for cat in page.get("categories", []):
                name = cat["title"].removeprefix("Category:")
                if eligible(name):
                    info["categories"].add(name)
        if "continue" not in result:
            return {
                n: {**p, "categories": sorted(p["categories"])}
                for n, p in pages.items()
            }
        continuation = result["continue"]


def words(text):
    return {
        w
        for w in re.findall(r"[^\W_]+", text.casefold())
        if len(w) > 2 and w not in STOP
    }


def card_packet(packet, pages, *, omit_stubs=False):
    context = words(packet["before"] + " " + packet["after"])
    inventory = [
        (pages[c["title"]] or {}).get("categories", []) for c in packet["candidates"]
    ]
    if omit_stubs:
        inventory = [
            [
                label
                for label in row
                if not re.search(r"\bstubs?$", label, re.IGNORECASE)
            ]
            for row in inventory
        ]
    frequencies = Counter(label for row in inventory for label in row)

    def priority(label):
        return -len(words(label) & context), frequencies[label] != 1, label

    return {
        **packet,
        "candidates": [
            {**c, "description": "; ".join(sorted(row, key=priority)[:3])}
            for c, row in zip(packet["candidates"], inventory, strict=True)
        ],
    }


def category_match(cards, ranking):
    """Rank by passage words exclusive to one candidate's displayed categories."""
    context = words(cards["before"] + " " + cards["after"])
    matches = {c["id"]: words(c["description"]) & context for c in cards["candidates"]}
    freq = Counter(w for terms in matches.values() for w in terms)
    ordered = [u for u in ranking if u in matches]
    return max(ordered, key=lambda u: sum(freq[w] == 1 for w in matches[u]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        raise FileExistsError(args.output)
    titles = sorted(
        {v["title"] for c in cohort(args.cache) for v in menu(c)["candidates"]}
    )
    pages = dict.fromkeys(titles)
    for start in range(0, len(titles), 32):
        pages.update(fetch_batch(titles[start : start + 32]))
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(pages, out, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        out.write("\n")
