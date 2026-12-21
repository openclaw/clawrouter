"""Test the frozen retail selector and its JS caller on independent retail checkpoints."""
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

CHECKPOINTS = {
    "gemini": ("geminipro-retail.json", "247c19252d5001bf8fba573e73dd7b46fc38da1afcc937008cd04ec41a658b7c",
               "vertex_ai/gemini-3-pro-preview", {"reasoning_effort": "high"},
               "ef9454a8dae83fbcedea47f2eb9955f95c2bcf5b", 123),
    "sonnet": ("claude-sonnet-4-5_enabled_retail_gpt-5.2_4trials.json",
               "f344a3a63783018b693f2a1a60b80b9d4f86fce6d5df74c0fcba647baacbea00",
               "anthropic/claude-sonnet-4-5-20250929", {"temperature": 0.0},
               "7324fb57cb6819e77937c79964db916f5b068e31", 300),
}
REFERENCE = "gpt-5.2_high_retail_gpt-5.2_4trials.json"


def pinned(path, digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"unexpected digest: {path.name}")
    return json.loads(data)


def load(cache, checkpoint="gemini"):
    archive, digest, model, settings, revision, seed = CHECKPOINTS[checkpoint]
    release = pinned(cache / archive, digest)
    reference = pinned(cache / REFERENCE, FILES[REFERENCE]["sha256"])
    tasks = {t["id"]: t for t in release["tasks"]}
    if len(tasks) != 114 or tasks != {t["id"]: t for t in reference["tasks"]}:
        raise ValueError("different retail tasks")
    info = dict(release["info"])
    agent = info.pop("agent_info")
    if (info.pop("git_commit") != revision or info.pop("seed") != seed or agent["implementation"] != "llm_agent"
            or agent["llm"] != model or agent["llm_args"] != settings
            or info != {k: v for k, v in reference["info"].items() if k not in ("git_commit", "seed", "agent_info")}):
        raise ValueError("unexpected checkpoint conditions")
    if seed == reference["info"]["seed"]:
        def seeds(data):
            return {(row["task_id"], row["trial"]): row["seed"] for row in data["simulations"]}
        if seeds(release) != seeds(reference):
            raise ValueError("trial seeds differ despite shared simulator seed")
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


def account(counts, policy, observed):
    counts.update({f"{policy}_calls": len(observed), f"{policy}_agent_turns": sum(d.agent_turns for d in observed),
                   f"{policy}_tokens": sum(d.input_tokens + d.output_tokens for d in observed),
                   f"{policy}_recorded_agent_cost": sum(d.agent_cost for d in observed),
                   f"{policy}_recorded_user_cost": sum(d.user_cost for d in observed)})


def run(cache, checkpoint="gemini"):
    tasks, rows = load(cache, checkpoint)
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
    differences = {p: defaultdict(list) for p in ("hybrid", "same_calls")}
    for (task, complete, draws, expected), result in zip(cases, results, strict=True):
        counts = counters["complete_tasks" if complete else "remaining_usable"]
        counts.update(decisions=1, single_reward=draws[0].reward, oracle_reward=max(d.reward for d in draws))
        account(counts, "single", draws[:1])
        rewards = {}
        for policy in ("corroborated", "hybrid", "same_calls"):
            calls = result[policy]["called"]
            source, count = expected[policy]
            if (result[policy]["source"] != source or result[policy]["digest"] != draws[source].transcript_digest
                    or calls != list(range(count))):
                raise ValueError("caller and exhaustive reference differ")
            rewards[policy] = draws[source].reward
            counts[f"{policy}_reward"] += rewards[policy]
            account(counts, policy, [draws[i] for i in calls])
        for policy, deltas in differences.items():
            delta = rewards[policy] - rewards["corroborated"]
            counts.update({f"{policy}_rescues": int(delta > 0), f"{policy}_losses": int(delta < 0)})
            if complete:
                deltas[task].append(delta)
    total = 4 * len(tasks)
    missing = total - len(cases)
    comparisons = {}
    for policy, deltas in differences.items():
        paired = [mean(values) for values in deltas.values()]
        net = sum(c[f"{policy}_reward"] - c["corroborated_reward"] for c in counters.values())
        comparisons[policy] = {
            "paired_interval": cluster_interval([[i] for i in range(len(paired))], paired),
            "all_task_delta_bounds": [(net - missing) / total, (net + missing) / total]}
    for counts in counters.values():
        counts.update(rescues=counts["hybrid_rescues"], losses=counts["hybrid_losses"])
    return {**comparisons["hybrid"], "complete_tasks": len(differences["hybrid"]), "ungraded_trials": sum(r is None for r in rows.values()),
            "unsupported_rotations": missing, "cohorts": counters, "comparisons": comparisons}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--checkpoint", choices=CHECKPOINTS, default="gemini")
    args = parser.parse_args()
    print(json.dumps(run(args.cache, args.checkpoint), indent=2))
