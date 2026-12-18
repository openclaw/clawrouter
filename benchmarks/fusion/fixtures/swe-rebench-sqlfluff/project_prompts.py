"""Rebuild the prompt comparison from local SWE-rebench Parquet shards."""

import argparse
import csv
import json
import sys
from collections import defaultdict
from functools import partial
from pathlib import Path

from compare_prompt import compare

HERE = Path(__file__).resolve().parent
CONFIGS = {
    "swelike-py/claude-opus-5-high-tools-2026": {0: "O0", 1: "O1", 2: "O2"},
    "swelike-py/gpt-56-sol-medium-tools-2026": {1: "S1"},
}
ARMS = ("O0", "O1", "O2", "S1")
FIELDS = (
    "issue",
    "draws",
    "status",
    "archivedChars",
    "publishedChars",
    "archivedSha256",
    "publishedSha256",
)


def collect(groups, statements, scope):
    found = defaultdict(dict)
    for metadata, load_traces in groups:
        selected = []
        for offset, row in enumerate(metadata):
            issue = row["instance_id"]
            arm = CONFIGS.get(row["agent_config_id"], {}).get(row["run_index"])
            if issue in scope and arm is not None:
                selected.append((offset, row, issue, arm))
        if not selected:
            continue
        traces = load_traces().column(0)
        for offset, row, issue, arm in selected:
            tr = json.loads(traces[offset].as_py())
            if (
                tr["instance_id"] != issue
                or tr["repository"] != scope[issue]
                or tr["trajectory_id"] != row["trajectory_id"]
                or tr["participant"]["key"] != row["agent_config_id"]
                or tr["run"]["attempt"] != "canonical"
                or tr["run"]["index"] != row["run_index"]
            ):
                raise ValueError(f"unexpected trajectory for {issue}/{arm}")
            if arm in found[issue]:
                raise ValueError(f"duplicate trajectory for {issue}/{arm}")
            found[issue][arm] = compare(tr, statements[issue])
    for issue in sorted(scope):
        arms = found[issue]
        if set(arms) != set(ARMS):
            raise ValueError(f"incomplete panel for {issue}: {sorted(arms)}")
        grouped = defaultdict(list)
        for arm in ARMS:
            values = tuple(arms[arm][field] for field in FIELDS[2:])
            grouped[values].append(arm)
        for values, draw_names in grouped.items():
            yield (issue, " ".join(draw_names), *values)


def parquet_groups(paths):
    import pyarrow.parquet as pq

    for path in paths:
        with pq.ParquetFile(path) as reader:
            for i in range(reader.num_row_groups):
                metadata = reader.read_row_group(
                    i,
                    columns=[
                        "instance_id",
                        "agent_config_id",
                        "run_index",
                        "trajectory_id",
                    ],
                )
                yield (
                    metadata.to_pylist(),
                    partial(reader.read_row_group, i, columns=["trajectory"]),
                )


def main():
    import pyarrow.parquet as pq

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tasks", type=Path)
    parser.add_argument("trajectories", type=Path, nargs="+")
    args = parser.parse_args()
    with (HERE.parent / "swe-rebench-retries" / "runner-evidence.csv").open() as handle:
        scope = {
            r["issue"]: r["repo"]
            for r in csv.DictReader(handle)
            if r["cohort"] == "spring"
        }
    public = pq.read_table(
        args.tasks,
        columns=["instance_id", "problem_statement"],
        filters=[("instance_id", "in", list(scope))],
    ).to_pylist()
    statements = {r["instance_id"]: r["problem_statement"] for r in public}
    if len(public) != len(statements) or statements.keys() != scope.keys():
        raise ValueError("published task set differs from the Spring panel")
    data = list(collect(parquet_groups(args.trajectories), statements, scope))
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(FIELDS)
    writer.writerows(data)


if __name__ == "__main__":
    main()
