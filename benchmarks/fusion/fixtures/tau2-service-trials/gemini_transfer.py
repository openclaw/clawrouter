"""Test the frozen retail selector and its JS caller on a separate Gemini release."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
from statistics import mean
import subprocess

from frontier import FILES
from process_transfer import fit, fold, select
from service_archive import load_domain, observe
from study import CYCLIC, cluster_interval

ARCHIVE = "geminipro-retail.json"
DIGEST = "247c19252d5001bf8fba573e73dd7b46fc38da1afcc937008cd04ec41a658b7c"
REFERENCE = "gpt-5.2_high_retail_gpt-5.2_4trials.json"


def pinned(path, digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"unexpected digest: {path.name}")
    return json.loads(data)


def load(cache):
    release = pinned(cache / ARCHIVE, DIGEST)
    reference = pinned(cache / REFERENCE, FILES[REFERENCE]["sha256"])
    tasks = {t["id"]: t for t in release["tasks"]}
    if len(tasks) != 114 or tasks != {t["id"]: t for t in reference["tasks"]}:
        raise ValueError("different retail tasks")
    info = dict(release["info"])
    agent = info.pop("agent_info")
    if (info.pop("git_commit") != "ef9454a8dae83fbcedea47f2eb9955f95c2bcf5b" or info.pop("seed") != 123
            or agent["llm"] != "vertex_ai/gemini-3-pro-preview" or agent["llm_args"] != {"reasoning_effort": "high"}
            or info != {k: v for k, v in reference["info"].items() if k not in ("git_commit", "seed", "agent_info")}):
        raise ValueError("unexpected Gemini release conditions")
    rows = {}
    for row in release["simulations"]:
        key = row["task_id"], row["trial"]
        if key in rows:
            raise ValueError("duplicate simulation")
        if row["reward_info"] is None:
            if row["termination_reason"] != "infrastructure_error":
                raise ValueError("unexpected missing grade")
            rows[key] = None
        else:
            rows[key] = observe(row, "retail")
    if set(rows) != {(t, i) for t in tasks for i in range(4)}:
        raise ValueError("missing or extra trials")
    return sorted(tasks), rows


def run(cache):
    tasks, rows = load(cache)
    old = load_domain(cache, "retail")
    if set(tasks) != {t for t, _ in next(iter(old.values()))}:
        raise ValueError("training and testing task ids differ")
    fits = [fit(old, [t for t in tasks if fold("retail", t) != f]) for f in range(5)]
    cases, projections = [], []
    for task in tasks:
        trials = [rows[task, i] for i in range(4)]
        for indices in CYCLIC:
            draws = [trials[i] for i in indices]
            if None in draws:
                continue
            scores = [sum(w * x for w, x in zip(fits[fold("retail", task)], d.evidence, strict=True)) for d in draws]
            projections.append([dict(proposal=d.proposal, score=s, digest=d.transcript_digest)
                                for d, s in zip(draws, scores, strict=True)])
            cases.append((task, all(trials), draws, select([d.proposal for d in draws], scores)))
    # Grades and task IDs stay outside the caller. The callback receives only the projection.
    output = subprocess.run(["node", Path(__file__).with_name("evidence_replay.mjs")], input=json.dumps(projections),
                            capture_output=True, text=True, check=True)
    results = json.loads(output.stdout)
    counters = defaultdict(Counter)
    deltas = defaultdict(list)
    for (task, complete, draws, expected), result in zip(cases, results, strict=True):
        counts = counters["complete_tasks" if complete else "remaining_usable"]
        counts.update(decisions=1, single_reward=draws[0].reward, oracle_reward=max(d.reward for d in draws))
        rewards = []
        for policy in ("corroborated", "hybrid"):
            calls = result[policy]["called"]
            source, count = expected[policy]
            if (result[policy]["source"] != source or result[policy]["digest"] != draws[source].transcript_digest
                    or calls != list(range(count))):
                raise ValueError("caller and exhaustive reference differ")
            rewards.append(draws[source].reward)
            counts.update({f"{policy}_reward": rewards[-1], f"{policy}_calls": len(calls),
                           f"{policy}_tokens": sum(draws[i].input_tokens + draws[i].output_tokens for i in calls)})
        delta = rewards[1] - rewards[0]
        counts.update(rescues=int(delta > 0), losses=int(delta < 0))
        if complete:
            deltas[task].append(delta)
    paired = [mean(values) for values in deltas.values()]
    total = 4 * len(tasks)
    missing = total - len(cases)
    net = sum(c["hybrid_reward"] - c["corroborated_reward"] for c in counters.values())
    return {"complete_tasks": len(deltas), "ungraded_trials": sum(r is None for r in rows.values()),
            "unsupported_rotations": missing, "cohorts": counters,
            "paired_interval": cluster_interval([[i] for i in range(len(paired))], paired),
            "all_task_delta_bounds": [(net - missing) / total, (net + missing) / total]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(run(parser.parse_args().cache), indent=2))
