"""Find the first observed isort frame containing the unaliased caller's malformed output."""

import argparse
import json
from pathlib import Path
import sys

from caller import cases


def locate(isort, source):
    target = source.resolve() / "isort"
    if Path(isort.__file__).resolve().parent != target:
        raise ValueError("loaded a different isort checkout")
    previous = {}
    seen = set()
    observations = []

    def trace(frame, event, value):
        path = Path(frame.f_code.co_filename)
        if not path.is_relative_to(target):
            return None
        if event not in ("line", "return"):
            return trace
        values = [("return", value)] if event == "return" and value is not None else frame.f_locals.items()
        for name, item in values:
            if not isinstance(item, str) or "; type: ignore[attr-defined]" not in item:
                continue
            if "from wheel import absent" not in item:
                continue
            key = (path, frame.f_code.co_name)
            if key not in seen:
                seen.add(key)
                observations.append({
                    "path": path.relative_to(target.parent).as_posix(), "function": key[1],
                    "line": frame.f_lineno, "previous": previous.get(id(frame)),
                    "event": event, "local": name, "value": item.strip()[:230],
                })
            break
        previous[id(frame)] = frame.f_lineno
        if event == "return":
            previous.pop(id(frame), None)
        return trace

    sample = cases()["no_alias"][0]
    prior = sys.gettrace()
    sys.settrace(trace)
    try:
        output = isort.code(sample, profile="black", line_length=100)
    finally:
        sys.settrace(prior)
    return {"sample": sample, "output": output, "seen": observations}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    root = parser.parse_args().source.resolve()
    sys.path.insert(0, str(root))
    import isort

    print(json.dumps(locate(isort, root), indent=2))
