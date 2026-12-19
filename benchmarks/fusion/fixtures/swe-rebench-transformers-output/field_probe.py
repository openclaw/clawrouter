"""Exercise dynamic input names introduced as string literals by candidate patches."""

import ast
import json
import sys
from pathlib import Path


def identifier_literals(source):
    return {
        node.value
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and node.value.isidentifier()
    }


def added_names(parent_source, candidate_sources):
    original = identifier_literals(parent_source)
    return sorted(
        set().union(*(identifier_literals(src) for src in candidate_sources)) - original
    )


def exercise(repo, names):
    sys.path.insert(0, str(repo / "src"))
    from transformers.modeling_outputs import BaseModelOutputWithPooling

    results = []
    for name in names:
        for kind in ("dict", "pairs"):
            entries = [(name, 7)]
            data = dict(entries) if kind == "dict" else entries
            try:
                output = BaseModelOutputWithPooling(data)
                output.memo = 5
                passed = (
                    dict(output) == {name: 7}
                    and getattr(output, name) == 7
                    and output.memo == 5
                    and output.to_tuple() == (7,)
                )
                result = "pass" if passed else "value mismatch"
            except Exception as exc:  # noqa: BLE001 -- record the actual program outcome.
                result = type(exc).__name__
            results.append({"name": name, "constructor": kind, "result": result})
    return results


if __name__ == "__main__":
    repo, names_path, out = map(Path, sys.argv[1:])
    out.write_text(
        json.dumps(exercise(repo, json.loads(names_path.read_text())), indent=2)
    )
