"""Verify the existing add_to_line contracts for ordinary comments."""

import json
from pathlib import Path
import sys


def verify(add):
    return {
        "ordinary": add(["red", "blue"], "import a", False, "  #") == "import a  # red; blue",
        "deduplicate": add(["red", "red", "blue"], "a", False, " #") == "a # red; blue",
        "bare": add([""], "a", False, "  #") == "a  #",
        "none": add(None, "a # old", False, " #") == "a # old",
        "absent": add([], "a", False, "") == "a",
        "removed": add(["new"], "a  # old", True, "  #") == "a  ",
        "custom_prefix": add(["red", "blue"], "a", False, "\t#") == "a\t# red; blue",
        "ordinary_prose": add(["why type: ignore?", "red"], "a", False, " #")
                          == "a # why type: ignore?; red",
        "non_directive": add(["type: ignored by callers", "red"], "a", False, " #")
                         == "a # type: ignored by callers; red",
    }


if __name__ == "__main__":
    source = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(source))
    from isort import comments
    assert Path(comments.__file__).resolve() == source / "isort" / "comments.py"
    print(json.dumps(verify(comments.add_to_line), sort_keys=True))
