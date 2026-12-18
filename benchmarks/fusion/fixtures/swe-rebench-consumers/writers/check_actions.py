"""Exercise the field's lifecycle with native submitter data on a trusted checkout."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

from scenario import CASES


def inspect_actions(call, submit):
    rendered = call("render", {})
    dom = {case: submit(rendered[case]["html"]) for case in CASES}
    # An empty entry list models a POST that did not activate either button.
    posts = {
        case: {
            "no_submitter": [],
            **{name: row["pairs"] for name, row in controls.items()},
        }
        for case, controls in dom.items()
    }
    stored = call("consume", posts)
    checks = {
        "existing_fields": rendered["legacy"] and stored["legacy"],
        "callable_default_once": rendered["normal"]["default_calls"] == 1,
    }
    for case, fields in CASES.items():
        names = {name for name, _ in fields}
        checks[case + "/initial"] = rendered[case]["initial"] == dict.fromkeys(names)
        for name, value in fields:
            if case == "empty" and name == "save":
                value = ""
            expected = {k: value if k == name else None for k in names}
            native = dom[case].get(name, {})
            checks[f"{case}/{name}/entries"] = native.get("pairs") == [[name, value]]
            data = stored[case].get(name, {})
            checks[f"{case}/{name}/dispatch"] = (
                data.get("state") == expected and data.get("action") == name
            )
        none = stored[case]["no_submitter"]
        checks[case + "/no_submitter"] = (
            none["state"] == dict.fromkeys(names) and none["action"] is None
        )
    return {
        "checks": checks,
        "initial": {k: rendered[k]["initial"] for k in CASES},
        "entries": posts,
        "controller": {k: stored[k] for k in CASES},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--chromium", type=Path, required=True)
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    sys.path.insert(0, str(here.parent))
    from probe import submit_in_browser

    def call(phase, data):
        result = subprocess.run(
            [
                str(args.python.absolute()),
                "-I",
                "-B",
                str(here / "scenario.py"),
                str(args.source.resolve()),
                phase,
            ],
            input=json.dumps(data),
            text=True,
            capture_output=True,
            check=True,
            timeout=45,
        )
        return json.loads(result.stdout)

    result = inspect_actions(
        call, lambda fields: submit_in_browser(args.chromium.absolute(), fields, None)
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
