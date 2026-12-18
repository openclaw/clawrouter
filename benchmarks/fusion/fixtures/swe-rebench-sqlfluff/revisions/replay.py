"""Replay a named SQLFluff repair or combine the two donors' production files."""

import argparse
import difflib
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = (
    "src/sqlfluff/core/default_config.cfg",
    "src/sqlfluff/rules/references/RF06.py",
    "src/sqlfluff/rules/references/__init__.py",
)


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def patches():
    data = json.loads((HERE / "predictions.json").read_text(encoding="utf-8"))
    if {k: digest(v) for k, v in data["patches"].items()} != data["sha256"]:
        raise ValueError("patch digests differ from the recorded predictions")
    return data


def composition(data, repo, choice):
    if len(choice) != len(FILES) or any(
        x not in ("parent", "opus", "astra") for x in choice
    ):
        raise ValueError(
            "supply parent, opus or astra once for each of the three files"
        )
    original = {
        f: subprocess.check_output(
            ["git", "-C", str(repo), "show", f"{data['base_commit']}:{f}"]
        )
        for f in FILES
    }
    versions = {"parent": original}
    with tempfile.TemporaryDirectory() as tmp:
        for donor, key in (("opus", "opus"), ("astra", "extended")):
            root = Path(tmp) / donor
            for file, b in original.items():
                dst = root / file
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(b)
            # A fresh index-free source tree avoids touching the supplied repository.
            subprocess.run(
                [
                    "git",
                    "apply",
                    "--no-index",
                    "--whitespace=nowarn",
                    *["--include=" + f for f in FILES],
                    "-",
                ],
                input=data["patches"][key].encode(),
                cwd=root,
                check=True,
            )
            versions[donor] = {f: (root / f).read_bytes() for f in FILES}
    diff = []
    for file, variant in zip(FILES, choice):
        before = original[file].decode().splitlines(keepends=True)
        after = versions[variant][file].decode().splitlines(keepends=True)
        diff.extend(
            difflib.unified_diff(
                before, after, fromfile="a/" + file, tofile="b/" + file
            )
        )
    return "".join(diff)


def select(evidence):
    eligible = [row for row in evidence["matrix"] if row["controlsPassed"]]
    return min(eligible, key=lambda r: (-r["publicPassed"], r["changedLines"], r["id"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--variant", help="Named model or matrix patch from predictions.json"
    )
    group.add_argument(
        "--composition",
        nargs=3,
        metavar=("CONFIG", "RULE", "PLUGIN"),
        help="Source of each file, in FILES order",
    )
    group.add_argument(
        "--select",
        action="store_true",
        help="Replay the recorded public decisions without reading benchmark grades",
    )
    parser.add_argument(
        "--source",
        type=Path,
        help="Local SQLFluff repository containing the exact parent commit",
    )
    args = parser.parse_args()
    evidence = json.loads((HERE / "public-results.json").read_text(encoding="utf-8"))
    if args.select:
        best = select(evidence)
        first = next(
            (
                k
                for k in ("evidence", "own", "both")
                if evidence["arms"][k]["passed"] == evidence["probes"]
            ),
            "matrix",
        )
        print(json.dumps({"matrix": best["id"], "revision": first}))
        return
    data = patches()
    if args.variant is not None:
        if args.variant not in data["patches"]:
            parser.error("unknown variant")
        patch = data["patches"][args.variant]
        label = args.variant
    else:
        if args.source is None:
            parser.error("--composition requires --source")
        label = "files-" + "-".join(args.composition)
        patch = composition(data, args.source, args.composition)
        match = next(row for row in evidence["matrix"] if row["id"] == label)
        if digest(patch) != match["sha256"]:
            raise ValueError("composition disagrees with the measured patch")
    print(
        json.dumps(
            {
                "instance_id": data["instance_id"],
                "model_name_or_path": "fusion-sqlfluff-" + label,
                "model_patch": patch,
            }
        )
    )


if __name__ == "__main__":
    main()
