"""Replay two released pointwise service-agent judgments without generating texts."""
import argparse
from collections import Counter, defaultdict
import hashlib
from itertools import permutations
import json
from pathlib import Path
from statistics import mean

from study import cluster_interval

TREES = {"selfchoice": "cb2f29cb1ac14d800ead8fb0f3b80d4eeeb2db2a",
         "gpt5-judge": "d104e2d95fdab821e3cff00cb9cf3728d53deee2"}
PARALLEL_TREES = (
    ("c70ac652b4323f94680b7ade38633ef992726a91", "d0c9791a570c14b46763c56a3aca194646c0d6f6"),
    ("6ce15e1da29adac79f36fa25a8eb44fe11420a0f", "b41e0b5f2f6cfb13ba98a742ab776869d7cf00d5"),
    ("56c29d9fb4f4797a15c8a69cb5744e48b9e69d44", "4d222f75b4c0bdfed3980fbc4c0adfee2d7e4d70"),
    ("2099061db16fb187292651c1823159a6bdd6a94b", "702f7c32a9ea9d1a484845147f0a72c5ea280583"),
)
POLICIES = ("single", "self", "external", "both", "either")


def git_id(kind, data):
    return hashlib.sha1(f"{kind} {len(data)}\0".encode() + data).digest()


def pinned_rows(directory, expected):
    tree = bytearray()
    for path in sorted(directory.iterdir()):
        if path.suffix != ".json" or not path.is_file() or path.is_symlink():
            raise ValueError("expected regular JSON files")
        data = path.read_bytes()
        tree.extend(b"100644 " + path.name.encode() + b"\0" + git_id("blob", data))
        yield path.stem, json.loads(data)
    if git_id("tree", tree).hex() != expected:
        raise ValueError("source tree differs from the pinned release")


def read_arm(root, name):
    directory = root / f"Qwen3-235B_tau2bench_{name}" / "evaluations"
    tasks = {}
    for stem, row in pinned_rows(directory, TREES[name]):
        if (row["task_id"] != stem or row["benchmark"] != "tau2bench" or row["num_passes"] != 4
                or sorted(p["pass"] for p in row["passes"]) != [1, 2, 3, 4]):
            raise ValueError("unexpected task/pass identity")
        draws = []
        for p in sorted(row["passes"], key=lambda p: p["pass"]):
            if (p["model_judgment"] not in ("Correct", "Wrong") or type(p["original_success"]) is not bool
                    or p["original_score"] != int(p["original_success"])
                    or type(p["tokens"]) is not int or p["tokens"] <= 0):
                raise ValueError("missing or inconsistent verdict, native grade or usage")
            draws.append((p["original_success"], p["model_judgment"] == "Correct", p["tokens"]))
        tasks[stem] = draws
    return tasks


def read_candidates(root, tasks):
    """Verify native grades and join token counts from the separate actor traces."""
    usage = defaultdict(list)
    for index, (grades, traces) in enumerate(PARALLEL_TREES):
        folder = root / f"pass_{index + 1}"
        ids = {}
        for key, row in pinned_rows(folder / "evaluations", grades):
            if (row["model_name"] != "bedrock/qwen.qwen3-235b-a22b-2507-v1:0"
                    or row["reward_info"]["reward"] != tasks[key][index][0]):
                raise ValueError("actor identity or independently released native reward differs")
            ids[key] = (row["domain"], row["task_id"])
        seen = set()
        for key, row in pinned_rows(folder / "traces", traces):
            trace = row["trace"]
            if (row["benchmark"] != "tau2" or (row["domain"], row["task_id"]) != ids[key]
                    or trace["task_id"] != row["task_id"]):
                raise ValueError("actor trace identity differs")
            prompt, output = trace["total_prompt_tokens"], trace["total_output_tokens"]
            if (type(prompt) is not int or type(output) is not int or min(prompt, output) < 0
                    or prompt + output != trace["total_tokens"] or prompt + output == 0):
                raise ValueError("actor usage is unavailable")
            usage[key].append((prompt, output))
            seen.add(key)
        if ids.keys() != tasks.keys() or seen != tasks.keys():
            raise ValueError("actor coverage differs")
    return usage


def choose(order, policy, judge):
    """Ask only the designated judge(s). The final candidate needs no judgment."""
    if policy == "single":
        return order[0], 1
    if policy not in POLICIES:
        raise ValueError("unknown judge policy")
    for count, i in enumerate(order[:-1], 1):
        if policy == "external":
            accepted = judge(1, i)
        else:
            accepted = judge(0, i)
            if (policy == "both" and accepted) or (policy == "either" and not accepted):
                accepted = judge(1, i)
        if accepted:
            return i, count
    return order[-1], len(order)


def evaluate(tasks, orders):
    totals = {policy: Counter() for policy in POLICIES}
    per_task = defaultdict(list)
    switches = defaultdict(Counter)
    verdicts = defaultdict(Counter)
    ceiling = 0
    fixed = Counter()
    for left, right, actor_usage in tasks:
        rewards = [x[0] for x in left]
        ceiling += max(rewards)
        fixed.update(actor_tokens=sum(prompt + output for prompt, output in actor_usage),
                     actor_reads=4, judge_calls_per_arm=4, self_tokens=sum(x[2] for x in left),
                     external_tokens=sum(x[2] for x in right))
        for i, reward in enumerate(rewards):
            cell = f"{int(left[i][1])}/{int(right[i][1])}"
            verdicts[cell].update(candidates=1, correct=int(reward))
        scores = defaultdict(list)
        for order in orders:
            chosen = {}
            for policy in POLICIES:
                counts = totals[policy]
                def judge(j, i):
                    _, ok, tokens = (left, right)[j][i]
                    counts["external_calls" if j else "self_calls"] += 1
                    counts["external_tokens" if j else "self_tokens"] += tokens
                    return ok
                selected, reads = choose(order, policy, judge)
                chosen[policy] = rewards[selected]
                scores[policy].append(rewards[selected])
                counts.update(reads=reads, successes=int(rewards[selected]), decisions=1,
                              actor_prompt=sum(actor_usage[i][0] for i in order[:reads]),
                              actor_output=sum(actor_usage[i][1] for i in order[:reads]))
            for control in ("self", "external"):
                switches[control].update(rescues=int(chosen["both"] > chosen[control]),
                                         losses=int(chosen["both"] < chosen[control]))
        for policy in POLICIES:
            per_task[policy].append(mean(scores[policy]))
    comparisons = {}
    for control in ("self", "external"):
        delta = [a - b for a, b in zip(per_task["both"], per_task[control], strict=True)]
        comparisons[control] = dict(delta=mean(delta), interval=cluster_interval([[i] for i in range(len(delta))], delta),
                                    **switches[control])
    delta = [a - b for a, b in zip(per_task["external"], per_task["self"], strict=True)]
    external_vs_self = dict(delta=mean(delta), interval=cluster_interval([[i] for i in range(len(delta))], delta))
    return dict(tasks=len(tasks), orders=len(orders), oracle=ceiling / len(tasks), verdicts=verdicts,
                external_vs_self=external_vs_self, all_four_upfront=fixed,
                policies={p: dict(score=mean(per_task[p]), **totals[p]) for p in POLICIES}, both_vs=comparisons)


def run(root, parallel):
    left, right = (read_arm(root, name) for name in TREES)
    if left.keys() != right.keys():
        raise ValueError("different task sets")
    usage = read_candidates(parallel, left)
    domains = defaultdict(list)
    for task, draws in left.items():
        if [r[0] for r in draws] != [r[0] for r in right[task]]:
            raise ValueError("judges do not share archived candidate grades")
        domain = task.split("_", 2)[1]
        domains[domain].append((draws, right[task], usage[task]))
    if {d: len(v) for d, v in domains.items()} != {"airline": 10, "retail": 20, "telecom": 20}:
        raise ValueError("unexpected service task coverage")
    domains["all"] = [pair for group in domains.values() for pair in group]
    return {d: {"all_orders": evaluate(pairs, list(permutations(range(4)))),
                "recorded_order": evaluate(pairs, [tuple(range(4))])} for d, pairs in domains.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="the pinned archive's general_agent/traces/self-choice directory")
    parser.add_argument("parallel", type=Path, help="the pinned Qwen3-235B_tau2bench_distraction_all directory")
    args = parser.parse_args()
    print(json.dumps(run(args.source, args.parallel), indent=2))
