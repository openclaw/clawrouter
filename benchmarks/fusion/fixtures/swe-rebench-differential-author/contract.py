"""Validate test-author inputs and calculate their intended observable results."""

import re
from collections import defaultdict
from graphlib import TopologicalSorter


def graph_edges(case):
    if set(case) not in ({"edges", "remove"}, {"chain", "remove"}):
        raise ValueError("supply edges or chain, and remove")
    if "chain" in case:
        n = case["chain"]
        if type(n) is not int or not 1 <= n <= 1500:
            raise ValueError("unsupported chain length")
        edges = [("", "n0")] + [(f"n{i - 1}", f"n{i}") for i in range(1, n)]
    else:
        edges = case["edges"]
        if not isinstance(edges, list) or not 1 <= len(edges) <= 24:
            raise ValueError("unsupported edge count")
    seen = {""}
    for pair in edges:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            raise ValueError("invalid edge")
        a, b = pair
        if (
            a not in seen
            or not isinstance(b, str)
            or not re.fullmatch("[a-z][a-z0-9]{0,12}", b)
        ):
            raise ValueError("introduce parents first with lowercase package names")
        seen.add(b)
    if (
        not isinstance(case["remove"], list)
        or not 1 <= len(case["remove"]) <= 6
        or not all(
            isinstance(v, str) and re.fullmatch("[a-z][a-z0-9]{0,12}", v)
            for v in case["remove"]
        )
    ):
        raise ValueError("invalid removal list")
    return edges


def validate_canvas(case):
    if set(case) != {"context", "operation", "argument", "name"}:
        raise ValueError("invalid feature case")
    if case["context"] not in ("account", "course", "user"):
        raise ValueError("unsupported receiver")
    if case["operation"] not in ("helper", "get", "set", "delete"):
        raise ValueError("unsupported operation")
    if case["argument"] not in ("string", "feature", "integer", "none"):
        raise ValueError("unsupported feature argument")
    name = case["name"]
    if not isinstance(name, str) or len(name) > 48:
        raise ValueError("unsupported name")
    if case["operation"] != "helper" and not re.fullmatch(r"[A-Za-z0-9_.-]+", name):
        raise ValueError("unsupported endpoint identifier")


def expected(project, case):
    if project == "fromager":
        children = defaultdict(set)
        ordered = TopologicalSorter()
        for parent, child in graph_edges(case):
            children[parent].add(child)
            ordered.add(child, parent)
        ordered.prepare()  # Cyclic orphan collection has no agreed contract in this panel.
        removed = set(case["remove"])
        reachable = {""}
        pending = [""]
        while pending:
            for child in children[pending.pop()] - reachable - removed:
                reachable.add(child)
                pending.append(child)
        return {"nodes": sorted(reachable - {""}), "consistent": True}
    if project != "canvasapi":
        raise ValueError("unknown project")
    validate_canvas(case)
    if case["argument"] in ("none", "integer"):
        return {"error": "TypeError"}  # Separately check this against the clean parent.
    if case["operation"] == "helper":
        return {"value": case["name"]}
    method = {"get": "GET", "set": "PUT", "delete": "DELETE"}[case["operation"]]
    return {
        "method": method,
        "path": f"{case['context']}s/31/features/flags/{case['name']}",
    }
