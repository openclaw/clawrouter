"""Transfer one frozen MMLU score mixture to complete ARC-Challenge continuations."""

import argparse
import ast
import base64
import json
import math
from collections import Counter
from pathlib import Path

from fetch import check
from replay import MODELS, decisions, decoded, probabilities, question_key, winner

SOURCES = Path(__file__).with_name("arc-sources.json")
FIT = Path(__file__).with_name("results.json")


def reader_decoders(blobs):
    from tokenizers import Tokenizer

    token_bytes = {}
    for line in blobs["cl100k_base.tiktoken"].splitlines():
        token, number = line.split()
        token_bytes[int(number)] = base64.b64decode(token, validate=True)
    decoders = {
        model: Tokenizer.from_buffer(blobs[f"{model}-tokenizer.json"]).decode
        for model in ("qwen", "mixtral")
    }
    decoders["dbrx"] = lambda ids: b"".join(token_bytes[i] for i in ids).decode()
    return decoders


def load_sources(cache):
    import pyarrow as pa
    import pyarrow.parquet as pq

    blobs = {}
    for filename, source in json.loads(SOURCES.read_bytes()).items():
        blob = (cache / filename).read_bytes()
        check(blob, source)
        blobs[filename] = blob
    decoders = reader_decoders(blobs)
    tables = {}
    for model in (*MODELS, "gold"):
        cols = (
            None
            if model == "gold"
            else [
                "example",
                "full_prompt",
                "choices",
                "gold",
                "predictions",
                "num_asked_few_shots",
                "num_effective_few_shots",
                "truncated",
                "cont_tokens",
                *(("acc", "acc_norm") if model == "falcon" else ("metrics",)),
            ]
        )
        tables[model] = pq.read_table(
            pa.BufferReader(blobs[model + ".parquet"]), columns=cols
        ).to_pylist()
    return tables, decoders


def join_key(example, options):
    return question_key(example), tuple(question_key(o) for o in options)


def official(rows):
    result = {}
    for row in rows:
        choices = row["choices"]
        labels, options = choices["label"], choices["text"]
        if (
            len(labels) != len(options)
            or len(set(labels)) != len(labels)
            or row["answerKey"] not in labels
        ):
            raise ValueError("invalid official answer labels")
        k = join_key("Question: " + row["question"] + "\nAnswer:", options)
        if k in result:
            raise ValueError("duplicate official question and option tuple")
        result[k] = labels.index(row["answerKey"])
    return result


def join_reader(rows, truth, decode):
    result = {}
    for row in rows:
        # The legacy Falcon receipt supplies the scored continuation strings directly.
        options = (
            ast.literal_eval(row["choices"])
            if decode is None
            else [decode(ids).strip() for ids in row["cont_tokens"]]
        )
        key = join_key(row["example"], options)
        if (
            key not in truth
            or key in result
            or not row["full_prompt"].endswith(row["example"])
        ):
            raise ValueError("unmatched question, option order, or duplicate receipt")
        width = len(options)
        if (
            decoded(row["num_asked_few_shots"]) != 25
            or decoded(row["num_effective_few_shots"]) != 25
            or decoded(row["truncated"]) != [0] * width
            or not all(options)
        ):
            raise ValueError("changed few-shot context, truncation or empty option")
        scores = decoded(row["predictions"])
        if len(scores) != width or not all(
            type(s) in (int, float) and math.isfinite(s) and s <= 0 for s in scores
        ):
            raise ValueError("invalid continuation scores")
        normalized = winner(
            [s / len(text) for s, text in zip(scores, options, strict=True)]
        )
        metrics = row.get("metrics", row)
        gold = truth[key]
        if (
            decoded(row["gold"]) not in ([], gold)
            or (winner(scores) == gold) != decoded(metrics["acc"])
            or (normalized == gold) != decoded(metrics["acc_norm"])
        ):
            raise ValueError("recorded raw or length-normalized accuracy differs")
        result[key] = row["full_prompt"], scores, normalized
    if result.keys() != truth.keys():
        raise ValueError("incomplete reader archive")
    return result


def evaluate(cache):
    weights = json.loads(FIT.read_bytes())["weights_in_tenths"]
    tables, decoders = load_sources(cache)
    truth = official(tables["gold"])
    readers = {m: join_reader(tables[m], truth, decoders.get(m)) for m in MODELS}
    correct, paired, widths = Counter(), {}, Counter()
    outside = 0
    for k, gold in truth.items():
        evidence = [readers[m][k] for m in MODELS]
        if len({e[0] for e in evidence}) != 1:
            raise ValueError("different full prompts")
        vectors = [e[1] for e in evidence]
        widths[len(vectors[0])] += 1
        answers = decisions(vectors)
        for m, e in zip(MODELS, evidence, strict=True):
            answers[m + "_length_normalized"] = e[2]
        probs = [probabilities(v) for v in vectors]
        for name in ("weighted", "top_two"):
            answers[name] = winner(
                [
                    math.fsum(w * p for w, p in zip(weights[name], col, strict=True))
                    for col in zip(*probs, strict=True)
                ]
            )
        hit = answers["weighted"] == gold
        outside += hit and all(answers[m] != gold for m in MODELS)
        for name, answer in answers.items():
            correct[name] += answer == gold
            if name != "weighted":
                delta = paired.setdefault(name, Counter())
                delta.update(
                    rescued=hit and answer != gold, spoiled=not hit and answer == gold
                )
    return {
        "items": len(truth),
        "options_per_item": widths,
        "weights_in_tenths": weights["weighted"],
        "correct": correct,
        "weighted_vs": paired,
        "correct_outside_raw_first_choices": outside,
        "archived_reader_vectors": len(truth) * 4,
        "vectors_used_by_weighted": len(truth) * 3,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(evaluate(parser.parse_args().cache), indent=2, sort_keys=True))
