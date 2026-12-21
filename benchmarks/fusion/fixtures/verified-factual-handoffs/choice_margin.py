"""Route fixed-choice packets using the generated label's token alternatives."""

import math
import re
from collections import defaultdict
from functools import partial
from statistics import median

from contextual_entity import parse
from local_receipts import key
from resolve_entity import planned
from retrieval_width import validate_cached_reading

KINDS = ("invalid", "unscorable", "exact", "censored")
CELLS = ("invalid", "unscorable", "low", "high")


def annotated_plan(packet):
    first, second = planned(packet, "qwen_handoff")
    req, labels = first
    if len(labels) > 9:
        raise ValueError("label margins support at most nine candidates")
    return (({**req, "logprobs": True, "top_logprobs": 5}, labels), second)


def token_bytes(token):
    if not isinstance(token, dict):
        raise TypeError("invalid token record")
    values = token.get("bytes")
    if (
        not isinstance(values, list)
        or not values
        or not all(type(n) is int and 0 <= n <= 255 for n in values)
    ):
        raise ValueError("invalid token bytes")
    return bytes(values)


def logprob(token):
    x = token.get("logprob")
    if type(x) not in (int, float) or not math.isfinite(x) or x > 0:
        raise ValueError("invalid token logprob")
    return x


def project_choice(data, labels):
    text = data["message"]["content"]
    choice = parse(
        {"answer": text, "stop": data.get("done_reason")}, {k: k for k in labels}
    )
    if choice is None:
        return {"kind": "invalid"}
    raw = text.encode()
    match = re.search(rb'"choice"\s*:\s*"C([1-9])"', raw)
    tokens = data.get("logprobs")
    if not match or choice != "C" + match[1].decode() or not isinstance(tokens, list):
        return {"kind": "unscorable"}
    try:
        return token_signal(raw, match.start(1), choice, labels, tokens)
    except (TypeError, ValueError, OverflowError):
        return {"kind": "unscorable"}


def token_signal(raw, offset, choice, labels, tokens):
    chunks = [token_bytes(t) for t in tokens]
    if b"".join(chunks) != raw:
        return {"kind": "unscorable"}
    for token, chunk in zip(tokens, chunks, strict=True):
        if offset >= len(chunk):
            offset -= len(chunk)
            continue
        top = token.get("top_logprobs", [])
        if not isinstance(top, list) or not top or len(top) > 5:
            return {"kind": "unscorable"}
        scores = {token_bytes(v): logprob(v) for v in top}
        if len(scores) != len(top) or chunk not in scores:
            return {"kind": "unscorable"}
        chosen = logprob(token)
        if abs(chosen - scores[chunk]) > 1e-5:
            return {"kind": "unscorable"}
        alternatives = [
            scores[replacement]
            for k in labels
            if k != choice
            and (replacement := chunk[:offset] + k[1:].encode() + chunk[offset + 1 :])
            in scores
        ]
        if alternatives:
            return {
                "kind": "exact",
                "margin": chosen - max(alternatives),
                "chosen_logprob": chosen,
            }
        if len(scores) == 5:
            return {
                "kind": "censored",
                "margin": chosen - min(scores.values()),
                "chosen_logprob": chosen,
            }
        return {"kind": "unscorable"}
    return {"kind": "unscorable"}


def reading(stage, journal):
    req, labels = stage
    r = journal.ask(req, project=partial(project_choice, labels=labels))
    return observation(stage, r), r


def observation(stage, receipt):
    req, labels = stage
    validate_cached_reading(receipt, req["model"])
    choice = parse(receipt, labels)
    signal = receipt.get("projection", {})
    if not isinstance(signal, dict):
        raise TypeError("invalid label projection")
    kind = signal.get("kind")
    if kind not in KINDS or (choice is None) != (kind == "invalid"):
        raise ValueError("missing or inconsistent label projection")
    if kind in ("exact", "censored"):
        if (
            set(signal) != {"kind", "margin", "chosen_logprob"}
            or not all(
                type(signal.get(k)) in (float, int) and math.isfinite(signal[k])
                for k in ("margin", "chosen_logprob")
            )
            or signal["chosen_logprob"] > 0
            or signal["margin"] < signal["chosen_logprob"] - 1e-5
            or (kind == "censored" and signal["margin"] < -1e-5)
        ):
            raise ValueError("invalid stored choice margin")
    elif set(signal) != {"kind"}:
        raise ValueError("unexpected margin for unscored choice")
    return {"id": key(req), "choice": choice, **signal}


def cell(row, threshold):
    if row["kind"] in ("invalid", "unscorable"):
        return row["kind"]
    return "low" if row["margin"] <= threshold else "high"


def fit(rows):
    margins = [r["margin"] for r, _ in rows if r["kind"] in ("exact", "censored")]
    threshold = median(margins)
    global_mean = sum(v for _, v in rows) / len(rows)
    by_group = defaultdict(list)
    by_cell = defaultdict(list)
    for r, v in rows:
        group = r["choice"] == r["preferred"]
        by_group[group].append(v)
        by_cell[group, cell(r, threshold)].append(v)
    gains = {}
    for group, label in ((True, "agree"), (False, "disagree")):
        g = by_group[group]
        prior = (sum(g) + 8 * global_mean) / (len(g) + 8)
        gains[label] = {}
        for name in CELLS:
            values = by_cell[group, name]
            gains[label][name] = (sum(values) + 8 * prior) / (len(values) + 8)
    return {"version": 1, "median_margin": threshold, "expected_gain": gains}


def validate_policy(policy):
    if (
        not isinstance(policy, dict)
        or type(policy.get("version")) is not int
        or policy["version"] != 1
        or not isinstance(policy.get("expected_gain"), dict)
        or set(policy["expected_gain"]) != {"agree", "disagree"}
    ):
        raise ValueError("invalid routing policy")
    v = policy.get("median_margin")
    if type(v) not in (int, float) or not math.isfinite(v):
        raise ValueError("invalid routing threshold")
    for gains in policy["expected_gain"].values():
        if (
            not isinstance(gains, dict)
            or set(gains) != set(CELLS)
            or any(
                type(v) not in (int, float) or not math.isfinite(v) or not -1 <= v <= 1
                for v in gains.values()
            )
        ):
            raise ValueError("invalid routing estimates")


def allocate(rows, quota, policy=None):
    if type(quota) is not int or not 0 <= quota <= len(rows):
        raise ValueError("invalid dense-read quota")
    if policy is not None:
        validate_policy(policy)

    def priority(i):
        r = rows[i]
        gain = (
            0
            if policy is None
            else policy["expected_gain"][
                "agree" if r["choice"] == r["preferred"] else "disagree"
            ][cell(r, policy["median_margin"])]
        )
        return (
            -gain,
            {"invalid": 0, "unscorable": 1}.get(r["kind"], 2),
            r.get("margin", 0),
            r["id"],
            i,
        )

    return set(sorted(range(len(rows)), key=priority)[:quota])
