"""Compare normalized full-answer fusion and a frozen cost-sensitive handoff."""

import argparse
import ast
import hashlib
import json
import math
import re
import statistics
from collections import Counter, defaultdict
from pathlib import Path

from arc_transfer import reader_decoders
from fetch import check
from replay import MODELS, decoded, probabilities, winner

HERE = Path(__file__).parent
SOURCES = HERE / "hellaswag-sources.json"
GAP = 0.06182890724314305
WEIGHTS = (3, 5, 2, 0)
INVENTORY = "efa37ba9123c90596946656dfb7d652c556fbdb0a738ac12e661fa15118052f9"


def hash_object(value):
    return hashlib.sha256(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()


def clean(text):
    # Match the HellaSwag evaluation harness, including whitespace after markup removal.
    return re.sub(r"\[.*?\]", "", text.strip().replace(" [title]", ". ")).replace(
        "  ", " "
    )


def source_rows(cache, sources, name, columns):
    import pyarrow as pa
    import pyarrow.parquet as pq

    blob = (cache / name).read_bytes()
    check(blob, sources[name])
    file = pq.ParquetFile(pa.BufferReader(blob))
    for batch in file.iter_batches(columns=columns, batch_size=256):
        yield from batch.to_pylist()


def tokenizers(cache):
    sources = json.loads((HERE / "arc-sources.json").read_bytes())
    blobs = {}
    for name in (
        "qwen-tokenizer.json",
        "mixtral-tokenizer.json",
        "cl100k_base.tiktoken",
    ):
        blobs[name] = (cache / name).read_bytes()
        check(blobs[name], sources[name])
    return reader_decoders(blobs)


def native_options(model, row, decoders):
    if model == "falcon":
        return ast.literal_eval(row["choices"])
    strings = [decoders[model](ids) for ids in row["cont_tokens"]]
    # A stand-alone Mixtral decode consumes the initial SentencePiece word boundary.
    if model == "mixtral":
        return strings
    if any(not s.startswith(" ") for s in strings):
        raise ValueError("missing continuation separator")
    return [s[1:] for s in strings]


def corpus(cache, arc_cache, *, scoring):
    sources = json.loads(SOURCES.read_bytes())
    decoders = tokenizers(arc_cache)
    cols = ["ind", "source_id", "activity_label", "ctx_a", "ctx_b", "endings"]
    inventory = {}
    for r in source_rows(
        cache, sources, "gold.parquet", cols + (["label"] if scoring else [])
    ):
        q = clean(
            r["activity_label"] + ": " + r["ctx_a"] + " " + r["ctx_b"].capitalize()
        )
        options = [clean(t) for t in r["endings"]]
        k = hash_object([q, options])
        if k in inventory or len(options) != 4 or not all(options):
            raise ValueError("duplicate or invalid official menu")
        rec = {
            "id": r["ind"],
            "source": r["source_id"],
            "lengths": list(map(len, options)),
            "readers": {},
        }
        if scoring:
            rec["gold"] = int(r["label"])
            if rec["gold"] not in range(4):
                raise ValueError("bad official label")
        inventory[k] = rec

    for model in MODELS:
        cols = [
            "example",
            "full_prompt",
            "cont_tokens",
            "num_effective_few_shots",
            "num_asked_few_shots",
            "truncated",
        ]
        if model == "falcon":
            cols.append("choices")
        if scoring:
            cols += [
                "predictions",
                "gold",
                *(["acc", "acc_norm"] if model == "falcon" else ["metrics"]),
            ]
        for r in source_rows(cache, sources, model + ".parquet", cols):
            options = native_options(model, r, decoders)
            k = hash_object([r["example"], options])
            if k not in inventory or model in inventory[k]["readers"]:
                raise ValueError(f"unmatched or duplicate scored menu for {model}")
            item = inventory[k]
            fingerprint = hashlib.sha256(r["full_prompt"].encode()).hexdigest()
            tokens = decoded(r["cont_tokens"])
            if (
                not r["full_prompt"].endswith(r["example"])
                or item.setdefault("prompt", fingerprint) != fingerprint
                or int(r["num_asked_few_shots"]) != 10
                or int(r["num_effective_few_shots"]) != 10
                or decoded(r["truncated"]) != [0] * 4
                or len(tokens) != 4
                or not all(tokens)
            ):
                raise ValueError("different effective input across readers")
            reading = {"tokens": list(map(len, tokens))}
            if scoring:
                scores = decoded(r["predictions"])
                if len(scores) != 4 or not all(
                    type(v) in (int, float) and math.isfinite(v) and v <= 0
                    for v in scores
                ):
                    raise ValueError("invalid four-candidate score vector")
                norm = [v / n for v, n in zip(scores, item["lengths"], strict=True)]
                gold = item["gold"]
                metrics = r.get("metrics", r)
                if (
                    decoded(r["gold"]) not in ([], gold)
                    or decoded(metrics["acc"]) != (winner(scores) == gold)
                    or decoded(metrics["acc_norm"]) != (winner(norm) == gold)
                ):
                    raise ValueError(f"native decisions differ for {model}")
                reading.update(raw=scores, normalized=norm)
            item["readers"][model] = reading
    ids = {(r["source"], r["id"]) for r in inventory.values()}
    if len(ids) != len(inventory) or any(
        set(r["readers"]) != set(MODELS) for r in inventory.values()
    ):
        raise ValueError("incomplete score inventory or duplicate official ID")
    seal = hash_object(
        [
            [
                k,
                r["id"],
                r["source"],
                r["prompt"],
                r["lengths"],
                [r["readers"][m]["tokens"] for m in MODELS],
            ]
            for k, r in sorted(inventory.items())
        ]
    )
    return inventory, seal


def arc_cutoff(arc_cache):
    import pyarrow as pa
    import pyarrow.parquet as pq

    sources = json.loads((HERE / "arc-sources.json").read_bytes())
    blob = (arc_cache / "mixtral.parquet").read_bytes()
    check(blob, sources["mixtral.parquet"])
    decoder = tokenizers(arc_cache)["mixtral"]
    rows = pq.read_table(
        pa.BufferReader(blob), columns=["predictions", "cont_tokens"]
    ).to_pylist()
    gaps = []
    for r in rows:
        scores = [
            v / len(decoder(ids).strip())
            for v, ids in zip(r["predictions"], r["cont_tokens"], strict=True)
        ]
        gaps.append(margin(scores))
    return statistics.quantiles(gaps, n=4, method="inclusive")[0]


def margin(scores):
    first, second = sorted(scores, reverse=True)[:2]
    return first - second


def mix_scores(vectors, weights):
    probs = [probabilities(v) for v in vectors]
    return [
        math.fsum(w * p for w, p in zip(weights, col, strict=True))
        for col in zip(*probs, strict=True)
    ]


def mix(vectors, weights):
    return winner(mix_scores(vectors, weights))


def route_decisions(item):
    readers = item["readers"]
    raw = [readers[m]["raw"] for m in MODELS]
    norm = [readers[m]["normalized"] for m in MODELS]
    support = dict(zip(MODELS, norm, strict=True))
    support.update({m + "_raw": v for m, v in zip(MODELS, raw, strict=True)})
    support["weighted_raw"] = mix_scores(raw, WEIGHTS)
    support["equal"] = mix_scores(norm, (1, 1, 1, 1))
    support["top_two"] = mix_scores(norm, (1, 1, 0, 0))
    support["weighted"] = mix_scores(norm, WEIGHTS)
    escalate = margin(support["mixtral"]) <= GAP
    support["cascade"] = support["weighted"] if escalate else support["mixtral"]
    support["gated_qwen_pair"] = support["top_two"] if escalate else support["mixtral"]
    support["gated_dbrx_pair"] = (
        mix_scores(norm, (0, 1, 1, 0)) if escalate else support["mixtral"]
    )
    answers = {name: winner(v) for name, v in support.items()}
    ties = {name: v.count(max(v)) > 1 for name, v in support.items()}
    votes = [answers[m] for m in MODELS]
    counts = Counter(votes)
    answers["plurality"] = max(votes, key=counts.__getitem__)
    ties["plurality"] = list(counts.values()).count(max(counts.values())) > 1
    return answers, ties, escalate


def routes(item):
    answers, _, escalate = route_decisions(item)
    return answers, escalate


def exact(w, l):
    n = w + l
    return min(1.0, 2 * sum(math.comb(n, i) for i in range(min(w, l) + 1)) / 2**n)


def summarize(rows):
    correct = Counter()
    paired = defaultdict(Counter)
    groups = defaultdict(Counter)
    escalated = outside_all = outside_contributors = 0
    for item, ans, used in rows:
        gold = item["gold"]
        correct.update({k: v == gold for k, v in ans.items()})
        escalated += used
        outside_all += ans["weighted"] == gold and all(ans[m] != gold for m in MODELS)
        outside_contributors += ans["weighted"] == gold and all(
            ans[m] != gold for m, w in zip(MODELS, WEIGHTS, strict=True) if w
        )
        for a in ("weighted", "cascade"):
            for b in ans:
                if a == b:
                    continue
                diff = int(ans[a] == gold) - int(ans[b] == gold)
                key = a + "_vs_" + b
                paired[key].update(rescued=diff > 0, spoiled=diff < 0)
                groups[key][item["source"]] += diff
    for key, delta in paired.items():
        group = groups[key].values()
        wins, losses = sum(v > 0 for v in group), sum(v < 0 for v in group)
        delta.update(
            groups_won=wins, groups_lost=losses, groups_tied=len(group) - wins - losses
        )
        delta["item_exact_p"] = exact(delta["rescued"], delta["spoiled"])
        delta["group_sign_p"] = exact(wins, losses)
    size = len(rows)
    return {
        "items": size,
        "source_groups": len({i["source"] for i, _, _ in rows}),
        "correct": correct,
        "paired": paired,
        "cascade_escalations": escalated,
        "cascade_reads": {"mixtral": size, "qwen": escalated, "dbrx": escalated},
        "weighted_reads": 3 * size,
        "gated_pair_reads": size + escalated,
        "random_same_quota_expected_correct": correct["mixtral"]
        + (correct["weighted"] - correct["mixtral"]) * escalated / size,
        "weighted_correct_outside_all_four_normalized_winners": outside_all,
        "weighted_correct_outside_three_contributing_normalized_winners": outside_contributors,
    }


def evaluate(cache, arc_cache, inventory_only=False):
    items, seal = corpus(cache, arc_cache, scoring=not inventory_only)
    out = {
        "inventory_sha256": seal,
        "items": len(items),
        "archive_vectors": len(items) * len(MODELS),
        "arc_mixtral_gap": arc_cutoff(arc_cache),
    }
    if seal != INVENTORY:
        raise ValueError("unlabeled input inventory changed")
    if out["arc_mixtral_gap"] != GAP:
        raise ValueError("ARC calibration changed")
    if inventory_only:
        return out
    rows = [(item, *routes(item)) for item in items.values()]
    by_domain = defaultdict(list)
    for r in rows:
        by_domain[r[0]["source"].split("~", 1)[0]].append(r)
    return {
        **out,
        "overall": summarize(rows),
        "domains": {k: summarize(v) for k, v in by_domain.items()},
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("arc_cache", type=Path)
    p.add_argument("--inventory-only", action="store_true")
    a = p.parse_args()
    print(
        json.dumps(
            evaluate(a.cache, a.arc_cache, a.inventory_only), sort_keys=True, indent=2
        )
    )
