"""Compare native 70B/80B mixed and repeated readers on identical four-choice tasks."""

import argparse
import hashlib
import json
import math
import re
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from fetch import MANIFEST, NATIVE_SUBJECTS
from hellaswag import hash_object
from replay import load_rows, probabilities, winner

sys.path.append(str(Path(__file__).resolve().parents[1] / "verified-factual-handoffs"))
from local_receipts import JUDGE, PINS, WRITER, checked_run, discordant_p, key

MODELS = {"llama": WRITER, "qwen": JUDGE}
LABELS = "ABCD"
NAMES = NATIVE_SUBJECTS


@dataclass(frozen=True)
class Case:
    id: str
    subject: str
    question: str
    choices: tuple
    gold: int
    starter: tuple
    primary: int


def cases(cache):
    manifest = json.loads(MANIFEST.read_bytes())
    out = []
    for subject in NAMES:
        distinct = {}
        for r in load_rows(cache, manifest, "gold", subject):
            if (
                r["subject"] != subject
                or len(r["choices"]) != 4
                or r["answer"] not in range(4)
            ):
                raise ValueError("invalid four-option source row")
            i = hash_object(
                ["local-label-fusion-v1", subject, r["question"], r["choices"]]
            )
            if i in distinct and distinct[i] != r:
                raise ValueError("conflicting source gold")
            distinct[i] = r
        chosen = sorted(distinct)[:32]
        if len(chosen) != 32:
            raise ValueError("incomplete subject")
        for rank, i in enumerate(chosen):
            r = distinct[i]
            opts = tuple(r["choices"])
            if len({s.strip().casefold() for s in opts}) != 4:
                raise ValueError("ambiguous candidate text")
            order = tuple(sorted(range(4), key=lambda ix: hash_object([i, ix])))
            out.append(
                Case(i, subject, r["question"], opts, r["answer"], order, rank % 2)
            )
    return out


def stage(c, family, reverse):
    order = c.starter[::-1] if reverse else c.starter
    msg = (
        c.question
        + "\n"
        + "\n".join(
            k + ". " + c.choices[ix] for k, ix in zip(LABELS, order, strict=True)
        )
        + "\nReturn only JSON with the answer letter."
    )
    req = {
        "model": MODELS[family],
        "messages": [{"role": "user", "content": msg}],
        "stream": False,
        "think": False,
        "format": {
            "type": "object",
            "properties": {"answer": {"type": "string", "enum": list(LABELS)}},
            "required": ["answer"],
            "additionalProperties": False,
        },
        "options": {
            "temperature": 0,
            "seed": 17,
            "num_ctx": 4096,
            "num_predict": 32,
            "top_p": 1,
            "repeat_penalty": 1,
        },
        "logprobs": True,
        "top_logprobs": 20,
        "keep_alive": "2m",
    }
    return req, order


def byte_string(values):
    if (
        not isinstance(values, list)
        or not values
        or not all(type(v) is int and 0 <= v <= 255 for v in values)
    ):
        raise ValueError("invalid token bytes")
    return bytes(values)


def unique_object(pairs):
    obj = dict(pairs)
    if len(pairs) != len(obj):
        raise ValueError("duplicate answer key")
    return obj


def project(data):
    invalid = {"kind": "invalid", "answer": None}
    message = data.get("message")
    if (
        data.get("done_reason") != "stop"
        or not isinstance(message, dict)
        or message.get("role") != "assistant"
        or message.get("refusal")
        or message.get("tool_calls")
        or message.get("function_call")
    ):
        return invalid
    content = message.get("content")
    try:
        obj = json.loads(content, object_pairs_hook=unique_object)
    except (TypeError, ValueError):
        return invalid
    if (
        not isinstance(obj, dict)
        or set(obj) != {"answer"}
        or obj["answer"] not in tuple(LABELS)
    ):
        return invalid
    answer = obj["answer"]
    partial = {"kind": "incomplete", "answer": answer}
    try:
        raw = content.encode()
        match = re.search(rb'"answer"\s*:\s*"([A-D])"', raw)
        if not match or match[1] != answer.encode():
            return partial
        tokens = data["logprobs"]
        chunks = [byte_string(t["bytes"]) for t in tokens]
        if b"".join(chunks) != raw:
            return partial
        pos = match.start(1)
        for row, chunk in zip(tokens, chunks, strict=True):
            if pos >= len(chunk):
                pos -= len(chunk)
                continue
            substitutions = {
                chunk[:pos] + v.encode() + chunk[pos + 1 :]: v for v in LABELS
            }
            values = {}
            for alt in row["top_logprobs"]:
                b = (
                    byte_string(alt["bytes"])
                    if "bytes" in alt
                    else alt["token"].encode()
                )
                if b not in substitutions:
                    continue
                v = substitutions[b]
                s = alt["logprob"]
                if (
                    v in values
                    or type(s) not in (float, int)
                    or not math.isfinite(s)
                    or s > 0
                ):
                    return partial
                values[v] = s
            chosen = row["logprob"]
            if (
                len(values) != 4
                or type(chosen) not in (int, float)
                or not math.isfinite(chosen)
                or abs(values[answer] - chosen) > 1e-5
            ):
                return partial
            return {
                "kind": "full",
                "answer": answer,
                "scores": [values[v] for v in LABELS],
            }
    except (KeyError, TypeError, ValueError, AttributeError):
        return partial
    return partial


def observed(receipt, order):
    if receipt["message_role"] != "assistant":
        return None, None
    z = receipt["projection"]
    hard = z["answer"]
    kind = z["kind"]
    if kind == "invalid" and hard is None:
        return None, None
    if hard not in tuple(LABELS) or kind not in ("full", "incomplete"):
        raise ValueError("invalid score projection")
    hard = order[LABELS.index(hard)]
    if kind == "incomplete":
        return hard, None
    scores = z["scores"]
    if len(scores) != 4 or any(
        type(v) not in (int, float) or not math.isfinite(v) or v > 0 for v in scores
    ):
        raise ValueError("invalid complete score table")
    values = dict(zip(order, probabilities(scores), strict=True))
    return hard, values


def combine(primary, secondary, order):
    h, a = primary
    j, b = secondary
    if a is None or b is None:
        return h if h is not None else j, False
    support = [a[ix] + b[ix] for ix in order]
    return order[winner(support)], support.count(max(support)) > 1


def score(cases, rows):
    correct = Counter()
    paired = defaultdict(Counter)
    charges = defaultdict(Counter)
    coverage = defaultdict(Counter)
    stats = Counter()
    for c in cases:
        p = c.primary
        s = 1 - p
        plan = {n: [(n, p)] for n in MODELS}
        plan.update(
            llama_other=[("llama", s)],
            qwen_other=[("qwen", s)],
            mixed=[("llama", s), ("qwen", p)],
            mixed_reversed=[("llama", p), ("qwen", s)],
            llama_repeat=[("llama", p), ("llama", s)],
            qwen_repeat=[("qwen", p), ("qwen", s)],
        )
        values = {}
        for arm, stages in plan.items():
            reads = []
            obs = []
            for f, r in stages:
                req, order = stage(c, f, r)
                receipt = rows[key(req)]
                reads.append(receipt)
                obs.append(observed(receipt, order))
            if len(obs) == 1:
                choice = obs[0][0]
                tied = False
            else:
                choice, tied = combine(*obs, c.starter)
            values[arm] = choice
            correct[arm] += choice == c.gold
            coverage[arm].update(
                all_tables=all(v[1] is not None for v in obs),
                ties=tied,
                unresolved=choice is None,
            )
            charges[arm].update(
                reads=len(reads),
                input_tokens=sum(v["prompt_tokens"] for v in reads),
                output_tokens=sum(v["output_tokens"] for v in reads),
            )
        for arm, choice in values.items():
            if arm != "mixed":
                change = int(values["mixed"] == c.gold) - int(choice == c.gold)
                paired[arm].update(rescued=change > 0, spoiled=change < 0)
        llama, qwen = values["llama_other"], values["qwen"]
        stats["mixed_inputs_agreed"] += llama is not None and llama == qwen
        stats["both_inputs_correct"] += llama == qwen == c.gold
        stats["only_llama_correct"] += llama == c.gold and qwen != c.gold
        stats["only_qwen_correct"] += qwen == c.gold and llama != c.gold
        stats["both_inputs_wrong"] += c.gold not in (llama, qwen)
        stats["mixed_correct_outside_both_hard_choices"] += values[
            "mixed"
        ] == c.gold and c.gold not in (llama, qwen)
    for counts in paired.values():
        counts["exact_p"] = discordant_p(counts["rescued"], counts["spoiled"])
    return {
        "items": len(cases),
        "correct": correct,
        "mixed_vs": paired,
        "charges": charges,
        "coverage": coverage,
        **stats,
    }


def requests_for(cases):
    requests = {}
    for family in MODELS:
        for case in cases:
            for reverse in (0, 1):
                req, _ = stage(case, family, reverse)
                requests[key(req)] = req
    if len(requests) != 4 * len(cases):
        raise ValueError("duplicate native study request")
    return requests


def packed_observations(rows):
    # Retain only the projection and token usage. Native text and timings stay local.
    fields = ("message_role", "projection", "prompt_tokens", "output_tokens")
    return b"".join(
        (
            json.dumps(
                {"key": k, **{f: rows[k][f] for f in fields}},
                sort_keys=True,
                separators=(",", ":"),
            )
            + "\n"
        ).encode()
        for k in sorted(rows)
    )


def read_observations(path, requests):
    rows = {}
    for line in path.read_bytes().splitlines():
        row = json.loads(line, object_pairs_hook=unique_object)
        k = row["key"]
        if k in rows or any(
            type(row[f]) is not int or row[f] < 0
            for f in ("prompt_tokens", "output_tokens")
        ):
            raise ValueError("duplicate observation or invalid usage")
        rows[k] = row
    if rows.keys() != requests.keys():
        raise ValueError("observations do not cover the frozen requests")
    return rows


def report(cases, rows):
    return {
        "observations_sha256": hashlib.sha256(packed_observations(rows)).hexdigest(),
        "source_sha256": {
            n: json.loads(MANIFEST.read_bytes())["gold"]["files"][n]["sha256"]
            for n in NAMES
        },
        "model_digests": PINS,
        "cohort_sha256": hash_object([c.id for c in cases]),
        "distinct_native_requests": len(rows),
        "overall": score(cases, rows),
        "subjects": {
            n: score([c for c in cases if c.subject == n], rows) for n in NAMES
        },
    }


def evaluate(cases, journal):
    requests = requests_for(cases)
    if not journal.done.keys() <= requests.keys():
        raise ValueError("foreign native requests")
    for req in requests.values():
        journal.ask(req, project=project)
    return report(cases, journal.done)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay", "observations"))
    p.add_argument("cache", type=Path)
    p.add_argument("input", type=Path, help="native journal or portable observations")
    p.add_argument("--expect-sha256", help="expected native journal SHA-256")
    p.add_argument(
        "--export-observations",
        type=Path,
        help="write portable observations on sealed replay",
    )
    a = p.parse_args()
    cohort = cases(a.cache)
    if a.export_observations and a.mode != "replay":
        p.error("export requires a sealed replay")
    if a.mode == "observations":
        if a.expect_sha256:
            p.error("--expect-sha256 applies to the native journal")
        result = report(cohort, read_observations(a.input, requests_for(cohort)))
    else:

        def run(items, journal):
            result = evaluate(items, journal)
            if a.export_observations:
                with a.export_observations.open("xb") as output:
                    output.write(packed_observations(journal.done))
            return result

        result = checked_run(
            cohort,
            a.input,
            a.mode,
            a.expect_sha256,
            evaluate=run,
            models=MODELS.values(),
        )
    print(json.dumps(result, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
