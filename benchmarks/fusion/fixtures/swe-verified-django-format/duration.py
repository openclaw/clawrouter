"""Emit a preselected duration grammar patch from the pinned Django parent."""
import argparse
import difflib
import hashlib
import json
from pathlib import Path
import tarfile

from replay import checked_file, HERE

SOURCE = "django/utils/dateparse.py"
ISSUE = "django__django-10999"


def materialize(source, clock, iso):
    start = source.index("standard_duration_re =")
    original = source[start:source.index("\n\n", start)]
    component = original.replace(r"(?=\d+:\d+)", r"(?=-?\d+:-?\d+)")
    whole = original.replace("    r'((?:(?P<hours>", "    r'(?P<sign>-?)'\n    r'((?:(?P<hours>")
    for field in ("hours", "minutes", "seconds"):
        whole = whole.replace(f"(?P<{field}>-?", f"(?P<{field}>")
    if clock == "H":
        definition = whole + "\n\n" + component.replace("standard_duration_re", "component_duration_re")
        source = source.replace("standard_duration_re.match(value) or",
                                "standard_duration_re.match(value) or\n        component_duration_re.match(value) or")
    else:
        definition = {"C": component, "U": whole}[clock]
    source = source.replace(original, definition)
    if iso == "A":
        source = source.replace("        return days + sign",
                                "        if match.re is iso8601_duration_re:\n            days *= sign\n        return days + sign")
    return source


def emit(folder, policy):
    pin = json.loads((HERE / "inputs.json").read_bytes())[ISSUE]
    with tarfile.open(checked_file(folder / (ISSUE + ".tar.gz"), pin["source"])) as archive:
        source = archive.extractfile(f"django-{pin['base']}/{SOURCE}").read().decode()
    updated = materialize(source, *policy)
    patch = "".join(difflib.unified_diff(source.splitlines(True), updated.splitlines(True), "a/" + SOURCE, "b/" + SOURCE))
    frozen = json.loads((HERE / "duration-study.json").read_bytes())["programs"]
    if hashlib.sha256(patch.encode()).hexdigest() != frozen[policy]:
        raise ValueError("duration patch differs from frozen program")
    return {"instance_id": ISSUE, "model_name_or_path": "duration-" + policy, "model_patch": patch}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("policy", choices=["CS", "CA", "US", "UA", "HS", "HA"])
    args = parser.parse_args()
    print(json.dumps(emit(args.folder, args.policy)))
