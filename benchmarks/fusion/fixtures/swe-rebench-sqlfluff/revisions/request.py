"""Reconstruct a frozen request body locally from the exact source and public issue."""

import argparse
import json
import subprocess
from pathlib import Path

from replay import HERE, digest, patches

ARMS = (
    "original",
    "extended",
    "evidence",
    "own",
    "both",
    "expected",
    "self",
    "duplicateF",
    "mixedF",
    "mixedR",
    "duplicateR",
)


def build(arm, repo, statement):
    plan = json.loads((HERE / "request-inputs.json").read_text(encoding="utf-8"))
    data = patches()
    full = statement.replace("\r\n", "\n").strip()
    if digest(full) != plan["statement"]["extended"]["sha256"]:
        raise ValueError("published problem statement differs from the recorded input")
    spec = plan["statement"]["original" if arm == "original" else "extended"]
    issue = full[: spec["chars"]]
    if digest(issue) != spec["sha256"]:
        raise ValueError("archived issue prefix differs")
    numbered = []
    for span in plan["source"]:
        path = span["path"]
        blob = subprocess.check_output(
            ["git", "-C", str(repo), "show", f"{data['base_commit']}:{path}"]
        ).decode()
        start = span["first"] - 1
        lines = blob.splitlines(keepends=True)[start : start + span["lines"]]
        if digest("".join(lines)) != span["sha256"]:
            raise ValueError(f"source span differs for {path}")
        numbered.append(
            {
                "path": path,
                "numbered": "\n".join(
                    f"{idx} | {line.removesuffix(chr(10))}"
                    for idx, line in enumerate(lines, start + 1)
                ),
            }
        )
    user = {"issue": issue, "source": numbered}
    direct = arm in ("original", "extended")
    if not direct:
        reports = plan["publicCheckResults"]
        if arm in ("duplicateF", "mixedF", "mixedR", "duplicateR"):
            own = reports["A"]
            other = reports["B"] if arm.startswith("mixed") else own
            reports = (
                {"Left": own, "Right": other}
                if arm.endswith("F")
                else {"Right": other, "Left": own}
            )
        elif arm == "self":
            reports = {"A": reports["A"]}
        elif arm == "expected":
            reports = {
                "publicExpectations": {
                    k: {"expected": v["expected"]} for k, v in reports["A"].items()
                }
            }
        drafts = {}
        if arm in ("own", "both"):
            drafts["A"] = data["patches"]["extended"]
        if arm == "both":
            drafts["B"] = data["patches"]["opus"]
        user.update(publicCheckResults=reports, candidateDrafts=drafts)
    messages = [
        {
            "role": "system",
            "content": plan["directInstructions" if direct else "revisionInstructions"],
        },
        {
            "role": "user",
            "content": json.dumps(user, ensure_ascii=False, separators=(",", ":")),
        },
    ]
    return {
        "model": plan["model"],
        "messages": messages,
        "max_completion_tokens": plan["max_completion_tokens"],
        "reasoning_effort": plan["reasoning_effort"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arm", choices=ARMS)
    parser.add_argument(
        "--source", type=Path, required=True, help="Local SQLFluff Git repository"
    )
    parser.add_argument(
        "--statement",
        type=Path,
        required=True,
        help="UTF-8 problem_statement value from the pinned task table",
    )
    args = parser.parse_args()
    print(
        json.dumps(
            build(args.arm, args.source, args.statement.read_text(encoding="utf-8")),
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
