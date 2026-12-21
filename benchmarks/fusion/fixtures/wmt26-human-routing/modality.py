"""Fit single-generation translation routes from language direction and the supplied source medium."""
import argparse
from collections import Counter, defaultdict
from html.parser import HTMLParser
import json
from pathlib import Path
import random
from statistics import mean

from replay import MODELS, filtered_release, fit_priors, paired_interval, project_filtered


class MediaTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.kinds = set()

    def handle_starttag(self, tag, attrs):
        if tag in {"img", "picture", "svg", "canvas"}:
            self.kinds.add("image")
        elif tag in {"audio", "video"}:
            self.kinds.add("audiovisual")
        elif tag in {"iframe", "embed", "object"}:
            self.kinds.add("embedded")


def medium(markup):
    tags = MediaTags()
    tags.feed(markup)
    tags.close()
    if len(tags.kinds) > 1:
        return "mixed"
    return next(iter(tags.kinds), "text")


def project_sources(official, filtered):
    rows = project_filtered(official, filtered)
    wanted = {(r["direction"], r["doc"], r["segment"]) for r in rows}
    sources = {}
    for direction, lines in filtered.items():
        direction = official["normalise_direction"](direction)
        for line in lines:
            for item in line["item"]:
                domain, doc, index = official["split_item_id"](item["item_id"])
                key = direction, domain + "_###_" + doc, index
                if key in wanted:
                    value = item["src"]
                    if not isinstance(value, str) or sources.setdefault(key, value) != value:
                        raise ValueError("Missing or inconsistent displayed source")
    for row in rows:
        row["medium"] = medium(sources[row["direction"], row["doc"], row["segment"]])
        row["domain"] = row["doc"].split("_###_", 1)[0]
    return rows


def fit_grouped(dev, rank, fallback, group):
    groups = defaultdict(list)
    for row in dev:
        groups[group(row)].append(row)
    winners = {}
    for key, observations in groups.items():
        prior = fallback(observations[0])
        scores = {model: 30 * prior[model] + sum(r["answers"][model]["score"] for r in observations)
                  for model in rank}
        winners[key] = max(rank, key=scores.get)
    return winners


def statistics(rows, arms=("fixed", "direction", "medium", "both", "domain")):
    if not rows:
        return dict(segments=0, documents=0)
    scores = {}
    for arm in arms:
        values = [r["answers"][r["choices"][arm]] for r in rows]
        scores[arm] = dict(quality=round(mean(v["score"] for v in values), 4),
                           flags=sum(v["major"] > 0 for v in values),
                           switches=sum(r["choices"][arm] != r["choices"]["direction"] for r in rows))
    return dict(segments=len(rows), documents=len({r["doc"] for r in rows}), scores=scores,
                interval_vs_direction=paired_interval(rows, "both", "direction"),
                interval_vs_fixed=paired_interval(rows, "both", "fixed"))


def evaluate(rows):
    complete = [r for r in rows if set(r["answers"]) == set(MODELS)]
    dev = [r for r in complete if r["dev"]]
    test = [r for r in complete if not r["dev"]]
    rank, global_means, priors = fit_priors(dev)

    def direction_prior(r):
        return priors.get(r["direction"], global_means)

    medium_only = fit_grouped(dev, rank, lambda r: global_means, lambda r: r["medium"])
    both = fit_grouped(dev, rank, direction_prior, lambda r: (r["direction"], r["medium"]))
    domain = fit_grouped(dev, rank, direction_prior, lambda r: (r["direction"], r["domain"]))

    def choices(r):
        d, m = r["direction"], r["medium"]
        first = max(rank, key=direction_prior(r).get)
        return dict(fixed=rank[0], direction=first, medium=medium_only.get(m, rank[0]),
                            both=both.get((d, m), first), domain=domain.get((d, r["domain"]), first))

    test = [{**r, "choices": choices(r)} for r in test]
    groups = defaultdict(list)
    for r in test:
        groups[r["direction"]].append(r)

    transfer = []
    used = ("fixed", "direction", "both")
    partial = [r for r in rows if not r["dev"] and set(r["answers"]) != set(MODELS)]
    for r in partial:
        picks = choices(r)
        if all(picks[arm] in r["answers"] for arm in used):
            transfer.append({**r, "choices": picks})
    seen = {r["doc"] for r in complete}

    rng = random.Random(2177)
    controls = []
    for _ in range(200):
        total = 0
        for items in groups.values():
            picks = [r["choices"]["both"] for r in items]
            rng.shuffle(picks)
            total += sum(r["answers"][m]["score"] for r, m in zip(items, picks, strict=True))
        controls.append(total / len(test))
    controls.sort()
    support = Counter((r["domain"], r["medium"]) for r in test)
    return dict(development=len(dev), fixed=rank[0], all=statistics(test), partial_candidates=len(partial),
                partial=statistics(transfer, used), new_documents=statistics([r for r in transfer if r["doc"] not in seen], used),
                by_medium={m: statistics([r for r in test if r["medium"] == m]) for m in sorted({r["medium"] for r in test})},
                domain_medium_support={d + "/" + m: n for (d, m), n in sorted(support.items())},
                shuffled=dict(mean=round(mean(controls), 4), low=round(controls[4], 4),
                              high=round(controls[194], 4)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    cfg = parser.parse_args()
    print(json.dumps(evaluate(project_sources(*filtered_release(cfg.annotations, cfg.builder))), indent=2))
