"""Compare held-fixed frontier proposals under public and authored test results."""

import argparse
import json
from pathlib import Path

from contract import expected

HERE = Path(__file__).resolve().parent


def choose(observations, oracle, targets, controls, a, b):
    def passed(arm, ix):
        return observations[arm][ix] == oracle[ix]

    if all(passed(b, i) for i in controls) and sum(passed(b, i) for i in targets) > sum(
        passed(a, i) for i in targets
    ):
        return b
    return a


def decisions(study):
    panel = {}
    for project, data in study["projects"].items():
        oracle = [expected(project, case) for case in data["inputs"]]
        observations = data["observations"]
        if len(data["parent"]) != len(oracle) or any(
            len(o) != len(oracle) for o in observations.values()
        ):
            raise ValueError("observation coverage differs from input coverage")
        rows = []
        for family, prefix in (("mixed", "S"), ("same", "O")):
            targets = [0]
            controls = [1]
            for authored in data["author"][family]["cases"]:
                if not authored["accepted"]:
                    continue
                ix = authored["index"]
                if (
                    not 2 <= ix < len(oracle)
                    or authored["input"] != data["inputs"][ix]
                    or authored["expected"] != oracle[ix]
                ):
                    raise ValueError("authored case differs from qualified input")
                if authored["control"]:
                    if data["parent"][ix] == oracle[ix]:
                        controls.append(ix)
                else:
                    targets.append(ix)
            for i in range(5):
                a, b = f"O{i}", f"{prefix}{(i + 1) % 5}"
                common = choose(observations, oracle, [0], [1], a, b)
                selected = choose(observations, oracle, targets, controls, a, b)
                rows.append(
                    {
                        "family": family,
                        "rotation": i,
                        "primary": a,
                        "peer": b,
                        "baseline": common,
                        "selected": selected,
                        "distinguished": any(
                            observations[a][j] != observations[b][j]
                            for j in targets + controls
                        ),
                    }
                )
        panel[project] = rows
    return panel


def summarize(panel, grades):
    summary = {}
    for project, rows in panel.items():
        scores = grades[project]
        for row in rows:
            # Rotation zero is the actual pair the author read. The other four reuse its checks.
            sample = "authored" if row["rotation"] == 0 else "other_rotations"
            key = f"{sample}/{row['family']}"
            result = summary.setdefault(
                key,
                dict.fromkeys(
                    (
                        "pairs",
                        "distinguished",
                        "primary",
                        "peer",
                        "baseline",
                        "selected",
                        "either",
                        "rescues",
                        "regressions",
                    ),
                    0,
                ),
            )
            result["pairs"] += 1
            result["distinguished"] += row["distinguished"]
            for k in ("primary", "peer", "baseline", "selected"):
                result[k] += scores[row[k]]
            result["either"] += scores[row["primary"]] or scores[row["peer"]]
            result["rescues"] += scores[row["selected"]] and not scores[row["primary"]]
            result["regressions"] += (
                scores[row["primary"]] and not scores[row["selected"]]
            )
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--choices", action="store_true", help="show grade-blind pair decisions"
    )
    args = parser.parse_args()
    data = json.loads((HERE / "study.json").read_bytes())
    panel = decisions(data)
    result = (
        panel
        if args.choices
        else summarize(panel, json.loads((HERE / "grades.json").read_bytes()))
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
