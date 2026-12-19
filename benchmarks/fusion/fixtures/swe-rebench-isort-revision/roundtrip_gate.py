"""Run the public promotion checks on an isort checkout with a candidate helper."""

import json
from pathlib import Path
import sys

from helper_controls import verify


def check(isort, add):
    prefix = "\t\t#"
    expected = "from palette import hue as tone\t\t# type: ignore[attr-defined]\t\t# regional annotation\n"
    multiline = "from palette import (  # regional annotation\n    hue as tone  # type: ignore[attr-defined]\n)\n"

    def format_once(text):
        return isort.code(text, profile="black", line_length=110, comment_prefix=prefix)

    boundaries = idempotent = True
    for example in (multiline, expected):
        first = format_once(example)
        second = format_once(first)
        boundaries &= first == second == expected
        idempotent &= first == second
    return {"boundaries": boundaries, "idempotent": idempotent, "ordinary": all(verify(add).values())}


if __name__ == "__main__":
    source = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(source))
    import isort
    from isort import comments

    if Path(comments.__file__).resolve() != source / "isort" / "comments.py":
        raise ValueError("loaded a different isort checkout")
    print(json.dumps(check(isort, comments.add_to_line), sort_keys=True))
