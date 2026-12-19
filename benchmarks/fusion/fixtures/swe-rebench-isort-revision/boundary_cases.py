"""Exercise four unaliased import callers against the actual formatter and mypy."""

import json
from pathlib import Path
import sys

from caller import IGNORE, block, imports
from verify_callers import check_diagnostics


CASES = {
    "reversed": (block("ferrule", "missing", IGNORE, "# release note"), "  #", ["# release note", IGNORE], []),
    "tabs": (block("ferrule", "missing", "# archive note", IGNORE), "\t\t#", ["# archive note", IGNORE], []),
    "ordinary": (block("ferrule", "missing", "# top note", "# bottom note"), "  #", [], ["missing"]),
    "scoped": (block("ferrule", "missing", "# local note", IGNORE) + "from zephyr import another\n",
               "  #", ["# local note", IGNORE], ["another"]),
}


def measure(isort):
    results = {}
    for name, (raw, prefix, notes, _) in CASES.items():
        options = {"profile": "black", "line_length": 100, "comment_prefix": prefix}
        text = isort.code(raw, **options)
        results[name] = {
            "output": text,
            "stable": isort.code(text, **options) == text,
            "imports": imports(text) == imports(raw),
            "notes": all(text.count(note) == 1 for note in notes),
            "configured": name != "tabs" or text.count(prefix) == 2,
        }
    outputs = {name: row["output"] for name, row in results.items()}
    diagnostics = check_diagnostics(outputs, {name: spec[0] for name, spec in CASES.items()})
    for name, errors in diagnostics.items():
        results[name]["diagnostics"] = errors == CASES[name][3]
    return results


if __name__ == "__main__":
    source = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(source))
    import isort

    if Path(isort.__file__).resolve().parent != source / "isort":
        raise ValueError("loaded a different isort checkout")
    print(json.dumps(measure(isort), indent=2, sort_keys=True))
