"""Run bounded ModelOutput construction and mutation cases. No model weights are used."""

import json
import sys
from collections import OrderedDict
from collections.abc import Iterator
from pathlib import Path

FIELDS = {"last_hidden_state", "pooler_output", "hidden_states", "attentions"}
NAMES = FIELDS | {"aux", "memo"}
SEEDS = {
    "empty",
    "tensor",
    "full",
    "dict",
    "pairs",
    "list",
    "ordered",
    "iterator",
    "named_pairs",
}
PUBLIC = [
    ["tensor", [["attr", "pooler_output", 9]]],
    ["full", [["attr", "pooler_output", 0]]],
    ["tensor", [["attr", "last_hidden_state", 6]]],
    ["empty", []],
    ["tensor", [["attr", "memo", 5]]],
    ["tensor", [["item", "aux", 3], ["attr", "aux", 8]]],
]
# These constructions and mutations are never shown to a writer or critic.
HIDDEN = [
    ["ordered", []],
    ["ordered", [["attr", "aux", 0], ["attr", "hidden_states", 4]]],
    ["iterator", []],
    ["iterator", [["attr", "attentions", 7]]],
    ["named_pairs", [["attr", "pooler_output", 8]]],
    ["named_pairs", [["attr", "memo", 1], ["item", "memo", 2], ["attr", "memo", 5]]],
    ["list", [["attr", "attentions", 0], ["attr", "last_hidden_state", 7]]],
    [
        "empty",
        [
            ["attr", "hidden_states", 0],
            ["item", "aux", 4],
            ["attr", "pooler_output", 5],
        ],
    ],
]
FIXED_CRITIC = [
    ["dict", []],
    ["pairs", [["attr", "aux", 0]]],
    ["empty", [["attr", "attentions", 0]]],
]


def exercise(repo, cases):
    sys.path.insert(0, str(repo / "src"))
    import torch
    from transformers.modeling_outputs import BaseModelOutputWithPooling

    def plain(value):
        if isinstance(value, torch.Tensor):
            return value.tolist()
        if isinstance(value, Iterator):
            return {"unexpected_iterator": True}
        if isinstance(value, (list, tuple)):
            return [plain(v) for v in value]
        if isinstance(value, dict):
            return {k: plain(v) for k, v in value.items()}
        return value

    results = []
    for seed, steps in cases:
        if seed not in SEEDS or len(steps) > 3:
            raise ValueError("invalid case")
        if seed == "empty":
            data, expected = {}, {}
        elif seed in {"tensor", "full"}:
            data, expected = (
                {"last_hidden_state": torch.tensor([1, 2])},
                {"last_hidden_state": [1, 2]},
            )
            if seed == "full":
                data["pooler_output"], expected["pooler_output"] = (
                    torch.tensor([4]),
                    [4],
                )
        elif seed == "list":
            data, expected = (
                {"last_hidden_state": [1, 2]},
                {"last_hidden_state": [1, 2]},
            )
        else:
            entries = [("aux", 3), ("pooler_output", 4)]
            if seed == "named_pairs":
                entries = [("last_hidden_state", 6), ("aux", 3)]
            constructors = {
                "dict": dict,
                "ordered": OrderedDict,
                "pairs": list,
                "named_pairs": list,
                "iterator": iter,
            }
            data, expected = (
                {"last_hidden_state": constructors[seed](entries)},
                dict(entries),
            )
        # Compare keys and named values independently. Tuple/index views must agree with the object's own iteration order.
        for op, field, value in steps:
            if (
                op not in ("attr", "item")
                or field not in NAMES
                or type(value) is not int
                or not 0 <= value <= 9
            ):
                raise ValueError("invalid mutation")
            if op == "item" or field in FIELDS or field in expected:
                expected[field] = value
        try:
            obj = BaseModelOutputWithPooling(**data)
            for op, field, value in steps:
                if op == "attr":
                    setattr(obj, field, value)
                else:
                    obj[field] = value
            keys = list(obj)
            actual = {k: plain(obj[k]) for k in keys}
            coherent = all(plain(getattr(obj, k)) == actual[k] for k in keys)
            coherent = (
                coherent
                and len(obj.to_tuple()) == len(keys)
                and all(
                    plain(obj[i]) == plain(obj.to_tuple()[i]) == actual[k]
                    for i, k in enumerate(keys)
                )
            )
        except Exception as exc:  # noqa: BLE001 -- the observed failure is the benchmark output.
            actual, coherent = {"error": type(exc).__name__}, False
        results.append(
            {
                "case": [seed, steps],
                "expected": expected,
                "actual": actual,
                "consistent_views": coherent,
                "passed": actual == expected and coherent,
            }
        )
    return results


if __name__ == "__main__":
    repo, spec, dest = sys.argv[1:]
    sets = {"public": PUBLIC, "hidden": HIDDEN, "fixed": FIXED_CRITIC}
    cases = sets[spec] if spec in sets else json.loads(Path(spec).read_bytes())
    Path(dest).write_text(json.dumps(exercise(Path(repo), cases), indent=2))
