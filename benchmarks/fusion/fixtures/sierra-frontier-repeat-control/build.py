"""Build an outcome table from the two pinned Sierra leaderboard indexes."""

import argparse
import csv
import hashlib
import json
from pathlib import Path


MODELS = {"opus": "anthropic/claude-opus-5", "gpt": "openai/responses/gpt-5.6-sol"}
HERE = Path(__file__).resolve().parent


def read_source(directory):
    source = {}
    for name, meta in json.loads((HERE / "inputs.json").read_text()).items():
        data = (directory / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != meta["sha256"]:
            raise ValueError(f"source digest mismatch: {name}")
        source[name] = json.loads(data)
    return source


def build(source):
    rows = {}
    reference = None
    for model, name in MODELS.items():
        index = source[model + "-results.json"]
        submission = source[model + "-submission.json"]
        info = index["info"]
        tasks = {task["id"]: task for task in index["tasks"]}
        shared = ({k: v for k, v in info.items() if k != "agent_info"}, tasks)
        if reference is not None and shared != reference:
            raise ValueError("different task definitions or simulation settings")
        reference = shared
        if (len(tasks) != len(index["tasks"]) or len(tasks) != 97 or info["num_trials"] != 4
                or info["seed"] != 300 or info["retrieval_config"] != "alltools"
                or info["agent_info"]["llm"] != name or info["user_info"]["llm"] != "gpt-5.2"
                or submission["methodology"]["tau2_bench_version"] != "1.0.1"):
            raise ValueError("unexpected cohort or model settings")
        observed = set()
        for attempt in index["simulation_index"]:
            task, trial = attempt["task_id"], attempt["trial"]
            if task not in tasks or type(trial) is not int or trial not in range(4) or (task, trial) in observed:
                raise ValueError("invalid or duplicate task trial")
            observed.add((task, trial))
            stop, reward = attempt["termination_reason"], attempt["reward"]
            if stop not in {"user_stop", "infrastructure_error"}:
                raise ValueError("unexpected termination reason")
            if stop == "infrastructure_error" and reward is not None:
                raise ValueError("graded infrastructure error")
            if stop == "user_stop" and (type(reward) not in (int, float) or reward not in (0, 1)):
                raise ValueError("unscored or nonbinary completed trial")
            key = hashlib.sha256(task.encode()).hexdigest()
            row = rows.setdefault((key, trial), {"task_sha256": key, "trial": trial})
            row[model + "_stop"] = stop
            row[model + "_reward"] = "" if reward is None else int(reward)
        if len(observed) != 4 * len(tasks):
            raise ValueError("incomplete set of attempts")
    return [rows[k] for k in sorted(rows)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = build(read_source(args.inputs))
    with args.output.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
