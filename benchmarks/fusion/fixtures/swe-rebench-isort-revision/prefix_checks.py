import json
from pathlib import Path
import sys


def observe(root):
    sys.path.insert(0, str(root))
    import isort
    from isort.comments import add_to_line
    assert Path(isort.__file__).resolve().parent == root / "isort"
    results = {}
    for label, prefix in (("tab", "\t#"), ("four", "    #"), ("mixed", " \t#"), ("tight", "#")):
        directive = "type: ignore[attr-defined]"
        other = "type: ignore[assignment]"
        text = "from chip import (  # keep note\n    absent as part  # type: ignore[attr-defined]\n)\n"
        expected = f"from chip import absent as part{prefix} {directive}{prefix} keep note"
        output = isort.code(text, profile="black", line_length=110, comment_prefix=prefix)
        results[label + "_caller"] = output == expected + "\n"
        results[label + "_repeat"] = isort.code(output, profile="black", line_length=110, comment_prefix=prefix) == output
        results[label + "_helper"] = add_to_line([directive, other, "keep note"], "x", False, prefix) == (
            f"x{prefix} {directive}{prefix} {other}{prefix} keep note")
    results["empty_prefix"] = add_to_line(["type: ignore", "keep"], "x", False, "") == "x type: ignore # keep"
    prefix = "    #"
    results["bare_embedded"] = add_to_line(["type: ignore  # note #42"], "x", False, prefix) == "x    # type: ignore    # note #42"
    results["ordinary_hash"] = add_to_line(["keep ticket #42", "review"], "x", False, prefix) == "x    # keep ticket #42; review"
    results["non_directive_hash"] = add_to_line(["type: ignored here # old", "review"], "x", False, prefix) == "x    # type: ignored here # old; review"
    return results


if __name__ == "__main__":
    print(json.dumps(observe(Path(sys.argv[1]).resolve()), sort_keys=True))
