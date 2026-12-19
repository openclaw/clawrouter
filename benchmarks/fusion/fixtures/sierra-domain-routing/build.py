"""Rebuild domain-routing trial summaries from uncompressed, pinned Sierra indexes."""

import argparse
import csv
import hashlib
import json
from math import fsum, isfinite
from pathlib import Path


HERE = Path(__file__).resolve().parent
DOMAINS = {"airline": 50, "retail": 114, "telecom": 114}


def load(root):
    sources = {}
    for name, src in json.loads((HERE / "inputs.json").read_text()).items():
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != src["sha256"]:
            raise ValueError(f"source digest mismatch: {name}")
        sources[name] = json.loads(data)
    return sources


def build(sources):
    result = []
    for domain, expected in DOMAINS.items():
        rows, common = {}, None
        for model in ("opus", "gpt"):
            d = sources[f"{model}-{domain}.json"]
            info = d["info"]
            tasks = {t["id"]: t for t in d["tasks"]}
            settings = (tasks, {k: v for k, v in info.items() if k != "agent_info"})
            if common is not None and settings != common:
                raise ValueError("different tasks or simulation settings")
            common = settings
            agent = info["agent_info"]
            if (agent["llm"].split("/")[-1] != {"opus": "claude-opus-4-5-20251101", "gpt": "gpt-5.2"}[model]
                    or agent["llm_args"]["reasoning_effort"] != "high" or info["user_info"]["llm"] != "gpt-5.2"
                    or len(tasks) != expected or len(d["tasks"]) != expected or info["num_trials"] != 4
                    or sources[model + "-submission.json"]["methodology"]["tau2_bench_version"] != "1.0.1"):
                raise ValueError("unexpected model, sample or harness")
            observed = {task: {} for task in tasks}
            for sim in d["simulation_index"]:
                task, trial = sim["task_id"], sim["trial"]
                reward, cost = sim["reward"], sim["agent_cost"]
                if task not in tasks or type(trial) is not int or trial not in range(4) or trial in observed[task]:
                    raise ValueError("invalid task or trial")
                if (sim["termination_reason"] != "user_stop" or type(reward) not in (float, int)
                        or reward not in (0, 1) or type(cost) not in (float, int) or not isfinite(cost) or cost <= 0):
                    raise ValueError("ungraded episode, infrastructure error or missing cost")
                observed[task][trial] = (int(reward), cost)
            for task, trials in observed.items():
                if len(trials) != 4:
                    raise ValueError("incomplete task")
                digest = hashlib.sha256(f"fusion-domain-v1|{domain}|{task}".encode()).hexdigest()
                scenario = json.dumps(tasks[task]["user_scenario"], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                scenario_key = hashlib.sha256(f"fusion-scenario-v1|{domain}|{scenario}".encode()).hexdigest()
                row = rows.setdefault(digest, {"domain": domain, "split_key": digest, "scenario_key": scenario_key})
                row[model] = "".join(str(trials[i][0]) for i in range(4))
                row[model + "_mean_agent_cost"] = fsum(v[1] for v in trials.values()) / 4
        result.extend(rows[key] for key in sorted(rows))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = build(load(args.inputs))
    with args.output.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
