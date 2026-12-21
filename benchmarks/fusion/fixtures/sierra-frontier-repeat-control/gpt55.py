"""Apply the existing repeat control to Sierra's pinned GPT-5.5 and Opus 5 indexes."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

from score import summarize


def read_index(directory, submission, digest):
    path = directory / (submission + "-bank-index.json")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"unexpected compressed index: {submission}")
    return json.loads(gzip.decompress(data))


def compare(directory):
    indexes = {
        "opus": read_index(directory, "claude-opus-5_sierra_2026-08-04", "fc8c4628edf03a1ee66337ac6cbc0d8e0d5d9b2c0435f55faa380704355c4de1"),
        "gpt": read_index(directory, "gpt-5-5_sierra_2026-05-05", "548003eb1c04147909a31a42bba0425ee4f3b3452d5e9190fb161e00334abbfe"),
    }
    environments = [{k: v for k, v in index["info"].items() if k != "agent_info"} for index in indexes.values()]
    definitions = [{t["id"]: t for t in index["tasks"]} for index in indexes.values()]
    if environments[0] != environments[1] or definitions[0] != definitions[1] or len(definitions[0]) != 97:
        raise ValueError("different tasks or non-agent simulation settings")
    tasks = {key: [{} for _ in range(4)] for key in sorted(definitions[0])}
    for arm, index in indexes.items():
        for row in index["simulation_index"]:
            trial = row["trial"]
            if type(trial) is not int or trial not in range(4):
                raise ValueError("invalid trial index")
            slot = tasks[row["task_id"]][trial]
            reward = row["reward"]
            if arm in slot or (row["termination_reason"], reward) not in {
                ("user_stop", 0), ("user_stop", 1), ("infrastructure_error", None)
            }:
                raise ValueError("duplicate trial or unexpected recorded outcome")
            slot[arm] = reward
    if any(slot.keys() != indexes.keys() for task in tasks.values() for slot in task):
        raise ValueError("incomplete trial pairs")
    all_tasks = list(tasks.values())
    complete = [task for task in all_tasks if all(None not in slot.values() for slot in task)]
    return {"all_attempts": summarize(all_tasks), "fully_graded_tasks": summarize(complete)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index_directory", type=Path)
    print(json.dumps(compare(parser.parse_args().index_directory), indent=2))
