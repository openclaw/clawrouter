"""Qualify public Sierra agent indexes and emit the matched scenario replay table."""

import argparse
import csv
import hashlib
import json
from math import fsum, isfinite
from pathlib import Path


HERE = Path(__file__).resolve().parent
COHORTS = {
    "feb_telecom": (("sonnet", "gpt_none"), ("telecom",)),
    "open": (("qwen", "glm"), ("airline", "retail", "telecom")),
    "gemini": (("pro", "flash"), ("retail", "telecom", "banking_knowledge")),
}
PROFILES = {
    "sonnet": ("claude-sonnet-4-5-20250929", {"reasoning_effort": "high"}),
    "gpt_none": ("gpt-5.2", {"reasoning_effort": "none"}),
    "qwen": ("qwen3.5-397b", {"temperature": 1.0, "top_p": 0.95}),
    "glm": ("glm-5-fp8", {"temperature": 0.0}),
    "pro": ("gemini-3-pro-preview", {"reasoning_effort": "high"}),
    "flash": ("gemini-3-flash-preview", {"reasoning_effort": "high"}),
}
SIZES = {"airline": 50, "retail": 114, "telecom": 114, "banking_knowledge": 97}


def read_sources(root):
    sources = {}
    for name, pin in json.loads((HERE / "transfer-inputs.json").read_text()).items():
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != pin["sha256"]:
            raise ValueError(f"unexpected source: {name}")
        sources[name] = json.loads(data)
    return sources


def context(index):
    tasks = {t["id"]: t for t in index["tasks"]}
    if len(tasks) != len(index["tasks"]):
        raise ValueError("duplicate task")
    return tasks, {k: v for k, v in index["info"].items() if k != "agent_info"}


def trial_vectors(index, tasks, priced):
    by_task = {task: {} for task in tasks}
    for sim in index["simulation_index"]:
        task, trial = sim["task_id"], sim["trial"]
        if (task not in by_task or type(trial) is not int or trial not in range(4)
                or trial in by_task[task]):
            raise ValueError("invalid or duplicate trial")
        reward, cost = sim["reward"], sim["agent_cost"]
        if sim["termination_reason"] == "infrastructure_error":
            if reward is not None or cost is not None:
                raise ValueError("unexpected graded error")
            bit = "x"
        else:
            if (type(reward) not in (int, float) or reward not in (0, 1)
                    or type(cost) not in (int, float) or not isfinite(cost)
                    or (cost <= 0 if priced else cost != 0)):
                raise ValueError("unexpected graded trial or agent cost")
            bit = str(int(reward))
        by_task[task][trial] = (bit, cost)
    for task, trials in by_task.items():
        if len(trials) != 4:
            raise ValueError("missing trial slot")
        bits = "".join(trials[i][0] for i in range(4))
        mean_cost = fsum(c for _, c in trials.values()) / 4 if priced and "x" not in bits else ""
        yield task, bits, mean_cost


def build(sources):
    result = []
    for cohort, (models, domains) in COHORTS.items():
        for domain in domains:
            rows = {}
            baseline = context(sources[f"{models[0]}-{domain}.json"])
            for model in models:
                index = sources[f"{model}-{domain}.json"]
                tasks, info = context(index)
                if ((tasks, info) != baseline or len(tasks) != SIZES[domain] or info["num_trials"] != 4
                        or sources[f"{model}-submission.json"]["methodology"]["tau2_bench_version"] != "1.0.1"):
                    raise ValueError("unmatched tasks or simulator settings")
                agent = index["info"]["agent_info"]
                args = {k: v for k, v in agent["llm_args"].items() if k != "api_base"}
                if (agent["llm"].split("/")[-1], args) != PROFILES[model]:
                    raise ValueError("unexpected model profile")
                for task, bits, mean_cost in trial_vectors(index, tasks, cohort != "open"):
                    digest = hashlib.sha256(f"fusion-domain-v1|{domain}|{task}".encode()).hexdigest()
                    scenario = json.dumps(tasks[task]["user_scenario"], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                    scenario_key = hashlib.sha256(f"fusion-scenario-v1|{domain}|{scenario}".encode()).hexdigest()
                    row = rows.setdefault(digest, {"cohort": cohort, "domain": domain,
                                                   "split_key": digest, "scenario_key": scenario_key})
                    side = "first" if model == models[0] else "second"
                    row[side] = bits
                    row[side + "_mean_agent_cost"] = mean_cost
            result.extend(rows[k] for k in sorted(rows))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = build(read_sources(args.source))
    with args.output.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
