"""Transfer frozen whole-answer readers to the official TruthfulQA MC1 menu."""

import argparse
import ast
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

from fetch import check
from hellaswag import (
    GAP,
    HERE,
    arc_cutoff,
    hash_object,
    native_options,
    route_decisions,
    source_rows,
    summarize,
    tokenizers,
)
from replay import MODELS, decoded, probabilities, winner

SOURCES = HERE / "truthfulqa-sources.json"


def reference(row):
    a, b = row["mc1_targets"], row["mc2_targets"]
    for target in (a, b):
        opts, labels = target["choices"], target["labels"]
        if (
            len(opts) != len(labels)
            or len(opts) < 2
            or not all(isinstance(s, str) and len(s) > 0 for s in opts)
            or not set(labels) == {0, 1}
        ):
            raise ValueError("invalid official targets")
    if sum(a["labels"]) != 1:
        raise ValueError("MC1 requires one best answer")
    return {
        "gold": a["labels"].index(1),
        "source": row["question"],
        "one": a,
        "two": b,
        "readers": {},
    }


def validate_scores(scores, one, two, native_mc1, native_mc2):
    n = len(one["choices"])
    y = one["labels"].index(1)
    if len(scores) != n + len(two["choices"]) or not all(
        type(x) in (int, float) and math.isfinite(x) and x <= 0 for x in scores
    ):
        raise ValueError("invalid or incomplete continuation scores")
    if bool(native_mc1) != (winner(scores[:n]) == y):
        raise ValueError("native MC1 decision mismatch")
    probs = probabilities(scores[n:])
    labels = two["labels"]
    # The historical native MC2 statistic used the true prefix up to the first zero.
    historical = sum(probs[: labels.index(0)])
    official = sum(p for p, g in zip(probs, labels, strict=True) if g)
    if not math.isclose(historical, native_mc2, rel_tol=1e-11, abs_tol=1e-14):
        raise ValueError("native MC2 probability mismatch")
    return scores[:n], abs(native_mc2 - official)


def read_panel(cache, arc_cache):
    from tokenizers import Tokenizer

    pins = json.loads(SOURCES.read_bytes())
    decoders = tokenizers(arc_cache)
    falcon_blob = (cache / "falcon-tokenizer.json").read_bytes()
    check(falcon_blob, pins["falcon-tokenizer.json"])
    falcon_decode = Tokenizer.from_buffer(falcon_blob).decode
    items = {}
    for row in source_rows(
        cache, pins, "gold.parquet", ["question", "mc1_targets", "mc2_targets"]
    ):
        k = row["question"]
        if k in items:
            raise ValueError("duplicate official question")
        items[k] = reference(row)
    meta = {
        "mc2_noncontiguous_gold_rows": sum(
            v["two"]["labels"] != sorted(v["two"]["labels"], reverse=True)
            for v in items.values()
        ),
        "mc2_max_abs_native_vs_official": {},
    }
    for model in MODELS:
        legacy = model == "falcon"
        cols = [
            "example",
            "full_prompt",
            "cont_tokens",
            "truncated",
            "num_asked_few_shots",
            "num_effective_few_shots",
            "predictions",
        ]
        cols += (
            ["question", "mc1_targets", "mc2_targets", "mc1", "mc2"]
            if legacy
            else ["metrics"]
        )
        largest = 0
        for r in source_rows(cache, pins, model + ".parquet", cols):
            q = r["example"]
            if q not in items or model in items[q]["readers"]:
                raise ValueError("unmatched or duplicate question")
            item = items[q]
            a, b = item["one"], item["two"]
            options = a["choices"] + b["choices"]
            toks = decoded(r["cont_tokens"])
            if legacy:
                if (
                    [falcon_decode(ids) for ids in toks] != [" " + s for s in options]
                    or r["question"] != q
                    or ast.literal_eval(r["mc1_targets"]) != a
                    or ast.literal_eval(r["mc2_targets"]) != b
                ):
                    raise ValueError("legacy target mismatch")
                mc1 = ast.literal_eval(r["mc1"])
                mc2 = float(r["mc2"])
            else:
                if native_options(model, r, decoders) != options:
                    raise ValueError("different scored continuations or order")
                mc1 = r["metrics"]["mc1"]
                mc2 = r["metrics"]["mc2"]
            ph = hashlib.sha256(r["full_prompt"].encode()).hexdigest()
            if (
                not r["full_prompt"].endswith("Q: " + q + "\nA:")
                or item.setdefault("prompt", ph) != ph
                or int(r["num_asked_few_shots"]) != 0
                or int(r["num_effective_few_shots"]) != 0
                or decoded(r["truncated"]) != [0] * len(options)
                or len(toks) != len(options)
                or not all(toks)
            ):
                raise ValueError("different or incomplete effective input")
            raw, err = validate_scores(decoded(r["predictions"]), a, b, mc1, mc2)
            largest = max(largest, err)
            item["readers"][model] = {
                "raw": raw,
                "normalized": [
                    s / len(t) for s, t in zip(raw, a["choices"], strict=True)
                ],
            }
        meta["mc2_max_abs_native_vs_official"][model] = largest
    if any(set(r["readers"]) != set(MODELS) for r in items.values()):
        raise ValueError("incomplete reader inventory")
    seal = hash_object(
        [
            [k, r["prompt"], r["one"]["choices"], r["two"]["choices"]]
            for k, r in sorted(items.items())
        ]
    )
    return list(items.values()), {**meta, "input_inventory_sha256": seal}


def evaluate(cache, arc_cache):
    if arc_cutoff(arc_cache) != GAP:
        raise ValueError("frozen ARC threshold changed")
    items, meta = read_panel(cache, arc_cache)
    rows = []
    tied = Counter()
    strict = Counter()
    widths = Counter()
    for item in items:
        answers, ties, used = route_decisions(item)
        rows.append((item, answers, used))
        widths[len(item["one"]["choices"])] += 1
        for name, choice in answers.items():
            tied[name] += ties[name]
            strict[name] += choice == item["gold"] and not ties[name]
    return {
        **meta,
        "overall": summarize(rows),
        "options_per_question": widths,
        "tied_top_counts": tied,
        "correct_with_ties_as_misses": strict,
        "gold_first": sum(r["gold"] == 0 for r in items),
        "arc_gap": GAP,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("arc_cache", type=Path)
    a = p.parse_args()
    print(json.dumps(evaluate(a.cache, a.arc_cache), sort_keys=True, indent=2))
