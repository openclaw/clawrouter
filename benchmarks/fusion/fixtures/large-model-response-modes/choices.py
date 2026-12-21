"""Replay disagreement handoffs on questions matched to independent AI2 answer keys."""

import argparse
import hashlib
import json
import math
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

import duckdb
from replay import ARMS, SOURCE_HASH, TRANSFER_HASH, digest, question_key

HERE = Path(__file__).resolve().parent
PREFIX = (
    "Answer the following multiple-choice question by selecting the correct option. "
    "You Must put your final answer letter in a parenthesis. Question: "
)


def verify(path, checksum):
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(f"release checksum mismatch for {path.name}")


def official_index(connection, folder):
    pins = json.loads((HERE / "choice-sources.json").read_bytes())
    index = defaultdict(list)
    for task, source in pins.items():
        stem = "question" if task == "arc_challenge" else "question_stem"
        for split, (_, checksum) in source["files"].items():
            path = folder / f"{task}-{split}.parquet"
            verify(path, checksum)
            rows = connection.execute(
                f'SELECT {stem}, choices, "answerKey" FROM read_parquet(?)',
                [str(path)],
            ).fetchall()
            for question, choices, gold in rows:
                labels = choices["label"]
                options = " ".join(
                    f"({label}) {value}"
                    for label, value in zip(labels, choices["text"], strict=True)
                )
                qid = digest(" ".join(f"{PREFIX}{question} {options}".split()))
                if not 2 <= len(set(labels)) == len(labels) <= 10 or gold not in labels:
                    raise ValueError("invalid official choice list or key")
                index[task, qid].append((labels, gold, split))
    return index


def read_answer(response, labels):
    mentions = [x.upper() for x in re.findall(r"\(\s*([a-zA-Z0-9])\s*\)", response)]
    last = mentions[-1] if mentions else None
    return {
        "answer": last if last in labels else None,
        "multiple": len(set(mentions).intersection(labels)) > 1,
    }


def load_cases(connection, path, checksum, index, prior):
    verify(path, checksum)
    rows = connection.execute(
        """
        SELECT task_name, llm, query, ground_truth, response, performance,
               input_tokens_num, output_tokens_num
        FROM read_parquet(?) WHERE task_name IN ('arc_challenge', 'openbook_qa')
        AND llm IN (SELECT unnest(?))
        """,
        [str(path), list(ARMS)],
    ).fetchall()
    return aligned_cases(rows, index, prior, {"arc_challenge", "openbook_qa"})


def aligned_cases(rows, index, prior, required_tasks):
    groups = defaultdict(dict)
    for task, arm, query, key, response, credit, inputs, outputs in rows:
        k = (task, question_key(query, arm))
        if arm in groups[k]:
            raise ValueError("duplicate arm within a question")
        groups[k][arm] = (key, response, credit, inputs, outputs)
    exclusions = Counter()
    official_splits = Counter()
    source_disagreements = Counter()
    cases = []
    for (task, qid), arms in sorted(groups.items()):
        matches = index.get((task, qid), [])
        if qid in prior:
            exclusions["seen_in_pilot"] += 1
            continue
        if len(matches) != 1:
            exclusions["ambiguous_official" if matches else "no_official_match"] += 1
            continue
        labels, gold, split = matches[0]
        if arms.keys() != set(ARMS):
            exclusions["missing_arm"] += 1
            continue
        if any(r[0] != gold for r in arms.values()):
            exclusions["archive_key_mismatch"] += 1
            continue
        panel = {}
        for arm in ARMS:
            _, response, credit, inp, out = arms[arm]
            if (
                not isinstance(response, str)
                or response.strip().lower() in ("", "nan", "null", "none", "error")
                or any(
                    x is None or not math.isfinite(x) or not x.is_integer() or x < 0
                    for x in (inp, out)
                )
            ):
                break
            panel[arm] = {
                **read_answer(response, labels),
                "tokens": int(inp + out),
                "credit": credit,
            }
        if len(panel) != len(ARMS):
            exclusions["missing_response_or_usage"] += 1
            continue
        official_splits[f"{task}/{split}"] += 1
        for arm, answer in panel.items():
            if answer["credit"] != int(answer["answer"] == gold):
                source_disagreements[arm] += 1
        cases.append(
            {"id": qid, "task": task, "choices": labels, "gold": gold, "arms": panel}
        )
    ids = {qid for _, qid in groups}
    if len(ids) != len(groups):
        raise ValueError("same content served by two workload names")
    if not required_tasks.issubset({c["task"] for c in cases}):
        raise ValueError("a workload has no independently matched complete panels")
    return (
        cases,
        ids,
        {
            "archive_questions": len(groups),
            "archive_model_records": len(rows),
            "excluded": dict(exclusions),
            "official_splits": dict(official_splits),
            "source_credit_mismatches": dict(source_disagreements),
        },
    )


def run_policies(cases):
    # Only observable choices are sent to the decision code. No keys or source grades.
    inputs = [
        {
            "id": c["id"],
            "choices": c["choices"],
            "arms": {
                a: {"answer": r["answer"], "multiple": r["multiple"]}
                for a, r in c["arms"].items()
            },
        }
        for c in cases
    ]
    raw = subprocess.check_output(
        ["node", HERE / "choice-votes.mjs"], input=json.dumps(inputs).encode()
    )
    decisions = json.loads(raw)
    if [c["id"] for c in cases] != [d["id"] for d in decisions]:
        raise ValueError("missing or reordered voting decision")
    return [d["routes"] for d in decisions]


def paired(cases, decisions, base, candidate):
    wins = losses = 0
    for c, routes in zip(cases, decisions, strict=True):
        before = routes[base]["answer"] == c["gold"]
        after = routes[candidate]["answer"] == c["gold"]
        wins += after and not before
        losses += before and not after
    n = wins + losses
    # Two-sided exact McNemar test on the discordant paired observations.
    p = min(
        1.0, 2 * sum(math.comb(n, i) for i in range(min(wins, losses) + 1)) / (2**n)
    )
    return {
        "rescues": wins,
        "losses": losses,
        "ties": len(cases) - n,
        "paired_p": float(f"{p:.6g}"),
    }


def summarize(cases, decisions, frozen_best):
    rows = {}
    for name in decisions[0]:
        counts = Counter(correct=0, wrong=0, unresolved=0, calls=0, tokens=0)
        by_task = defaultdict(lambda: Counter(correct=0, wrong=0, unresolved=0))
        for c, routes in zip(cases, decisions, strict=True):
            answer = routes[name]["answer"]
            verdict = (
                "unresolved"
                if answer is None
                else "correct"
                if answer == c["gold"]
                else "wrong"
            )
            used = routes[name]["used"]
            counts[verdict] += 1
            counts["calls"] += len(used)
            counts["tokens"] += sum(c["arms"][arm]["tokens"] for arm in used)
            by_task[c["task"]][verdict] += 1
        rows[name] = {**counts, "workloads": dict(by_task)}
    best = min(
        ARMS, key=lambda a: (-rows[a]["correct"], rows[a]["tokens"], ARMS.index(a))
    )
    reference = frozen_best or best
    comparisons = {
        "different_vs_same_family_referee": ("same_family_referee", "peer_referee"),
        "referee_vs_first_priority": ("first_priority", "peer_referee"),
        "different_vs_same_family_first_pair": (
            "same_family_first_pair",
            "peer_referee",
        ),
        "panel_vs_pilot_best_fixed": (reference, "peer_referee"),
        "panel_vs_r1_think": ("deepseek-r1_think", "peer_referee"),
        "ambiguity_peer_vs_second_view": ("ambiguity_second_view", "ambiguity_peer"),
        "ambiguity_peer_vs_mixtral": ("mixtral-8x22b-instruct-v0.1", "ambiguity_peer"),
    }
    return {
        "cases": len(cases),
        "fixed_reference": reference,
        "observed_best_fixed": best,
        "routes": rows,
        "paired": {k: paired(cases, decisions, *v) for k, v in comparisons.items()},
    }


def report(cache):
    with duckdb.connect() as con:
        index = official_index(con, cache / "official")
        prior = set()
        output = {}
        best = None
        for name, filename, checksum in [
            ("pilot", "partial-test.parquet", SOURCE_HASH),
            ("transfer", "train.parquet", TRANSFER_HASH),
        ]:
            cases, keys, coverage = load_cases(
                con, cache / filename, checksum, index, prior
            )
            measured = summarize(cases, run_policies(cases), best)
            output[name] = {**coverage, **measured}
            prior.update(keys)
            best = measured["fixed_reference"]
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(report(parser.parse_args().cache), indent=2))
