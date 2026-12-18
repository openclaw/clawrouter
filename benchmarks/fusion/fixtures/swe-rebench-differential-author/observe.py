"""Exercise declarative inputs against a trusted, already patched source tree."""

import argparse
import io
import json
import sys
from pathlib import Path
from unittest.mock import Mock

from contract import graph_edges, validate_canvas


def graph_case(case):
    from fromager.dependency_graph import DependencyGraph
    from fromager.requirements_file import RequirementType
    from packaging.requirements import Requirement
    from packaging.utils import canonicalize_name
    from packaging.version import Version

    # All fixture packages have a single version. The empty string is Fromager's root.
    graph = DependencyGraph()
    one = Version("1")
    for parent, child in graph_edges(case):
        graph.add_dependency(
            canonicalize_name(parent) if parent else None,
            one if parent else None,
            RequirementType.INSTALL if parent else RequirementType.TOP_LEVEL,
            Requirement(child),
            one,
        )
    for name in case["remove"]:
        graph.remove_dependency(canonicalize_name(name), one)
    serialized = io.StringIO()
    graph.serialize(serialized)
    names = {n.canonicalized_name for k, n in graph.nodes.items() if k}
    serialized_keys = set(json.loads(serialized.getvalue()))
    forward = sorted(
        (p.key, edge.key) for p in graph.nodes.values() for edge in p.children
    )
    backward = sorted(
        (edge.key, c.key) for c in graph.nodes.values() for edge in c.parents
    )
    return {
        "nodes": sorted(names),
        "consistent": forward == backward and serialized_keys == set(graph.nodes),
    }


def canvas_case(case):
    from canvasapi.account import Account
    from canvasapi.course import Course
    from canvasapi.feature import Feature, FeatureFlag
    from canvasapi.user import User
    from canvasapi.util import obj_or_str

    validate_canvas(case)
    classes = {"account": Account, "course": Course, "user": User}
    context, op, kind, name = (
        case[k] for k in ("context", "operation", "argument", "name")
    )
    # Only the requester is a test double. The library builds the request path.
    requester = Mock()
    response_data = {
        "context_type": context.capitalize(),
        "context_id": 31,
        "state": "on",
        "feature": name,
    }
    requester.request.return_value.json.return_value = response_data
    obj = Feature(
        requester,
        {
            context + "_id": 31,
            "name": name,
            "display_name": name,
            "applies_to": context,
        },
    )
    argument = {"string": name, "feature": obj, "integer": 31, "none": None}[kind]
    try:
        if op == "helper":
            return {"value": obj_or_str(argument, "name", (Feature,))}
        if op == "get":
            classes[context](requester, {"id": 31}).get_feature_flag(argument)
        else:
            flag = FeatureFlag(requester, response_data)
            if op == "set":
                flag.set_feature_flag(argument)
            else:
                flag.delete(argument)
        method, uri = requester.request.call_args.args[:2]
        return {"method": method, "path": uri}
    except (AttributeError, TypeError, ValueError) as exc:
        return {"error": type(exc).__name__}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", choices=["fromager", "canvasapi"])
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    folder = args.source.resolve()
    sys.path.insert(0, str(folder / "src" if args.project == "fromager" else folder))
    fn = graph_case if args.project == "fromager" else canvas_case
    observed = []
    for case in json.load(sys.stdin):
        try:
            observed.append(fn(case))
        except (ValueError, KeyError, RuntimeError, TypeError, AttributeError) as exc:
            observed.append({"error": type(exc).__name__})
    print(json.dumps(observed))


if __name__ == "__main__":
    main()
