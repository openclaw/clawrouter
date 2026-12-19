"""Check a caller adding dynamic keys after construction, independently of the original oracle."""

import json
import sys
from pathlib import Path


def exercise(repo, names):
    sys.path.insert(0, str(repo / "src"))
    from transformers.modeling_outputs import BaseModelOutputWithPooling

    rows = []
    for name in names:
        for value in (3, ("ordinary", "value")):
            try:
                output = BaseModelOutputWithPooling()
                output[name] = value
                output.memo = 1
                ok = (
                    dict(output) == {name: value}
                    and output.memo == 1
                    and output.to_tuple() == (value,)
                )
                result = "pass" if ok else "value mismatch"
            except Exception as exc:  # noqa: BLE001 -- record the actual program outcome.
                result = type(exc).__name__
            rows.append({"name": name, "value": value, "result": result})
    return rows


if __name__ == "__main__":
    repo, names, out = map(Path, sys.argv[1:])
    out.write_text(json.dumps(exercise(repo, json.loads(names.read_text())), indent=2))
