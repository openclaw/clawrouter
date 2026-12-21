"""Qualify upstream fixes and unchanged parents against both panels."""

import argparse
import json
from pathlib import Path

from cases import BRIEFS, grade, source


def qualify(cache, fetch):
    result = {}
    for name in BRIEFS:
        source(cache, name, "license", fetch)
        tests = source(cache, name, "tests", fetch)
        controls = {
            k: grade(source(cache, name, k, fetch), name, tests)
            for k in ("fixed", "parent")
        }
        fixed, parent = controls["fixed"], controls["parent"]
        if not all(fixed["public"] + list(fixed["upstream"].values())):
            raise ValueError(f"fixed control failed: {name} {fixed}")
        if all(parent["upstream"].values()) or all(parent["public"][:2]):
            raise ValueError("unchanged control lacks a failing case: " + name)
        result[name] = controls
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(qualify(args.cache, args.fetch), sort_keys=True, indent=2))
