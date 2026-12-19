from collections import Counter
import io
import json

ROOT = ""
A, B, C, D, E, A2 = ("a==1", "b==1", "c==1", "d==1", "e==1", "a==2")


def cases():
    diamond = [(ROOT, A), (ROOT, B), (A, C), (A, D), (C, E), (D, E)]
    shared = [(ROOT, A), (ROOT, B), (A, C), (B, C), (B, D)]
    return {
        "public": {
            "chain": ([(ROOT, A), (A, B), (B, C)], [A]),
            "shared": (shared, [A]),
        },
        "withheld": {
            "diamond": (diamond, [A]),
            "duplicate_edges": (shared + [(A, C), (B, D)], [A]),
            "distinct_versions": ([(ROOT, A), (ROOT, A2), (A, C), (A2, D)], [A]),
            "left_then_right": (shared, [A, B]),
            "right_then_left": (shared, [B, A]),
            "independent_branch": ([(ROOT, A), (ROOT, B), (A, C), (B, D), (D, E)], [A]),
        },
    }


def reachable(edges, removed):
    children = {}
    for parent, child in edges:
        children.setdefault(parent, []).append(child)
    remaining = {ROOT}
    frontier = [ROOT]
    while frontier:
        for child in children.get(frontier.pop(), []):
            if child not in removed and child not in remaining:
                remaining.add(child)
                frontier.append(child)
    return remaining, Counter((p, c) for p, c in edges if p in remaining and c in remaining)


def checks(graph, remaining, edges):
    outgoing = Counter((key, edge.key) for key, node in graph.nodes.items() for edge in node.children)
    incoming = Counter((edge.key, key) for key, node in graph.nodes.items() for edge in node.parents)
    stream = io.StringIO()
    graph.serialize(stream)
    return {
        "nodes": set(graph.nodes) == remaining,
        "outgoing": outgoing == edges,
        "incoming": incoming == edges,
        "serialized_nodes": set(json.loads(stream.getvalue())) == remaining,
    }


def observe(phase):
    from fromager.dependency_graph import DependencyGraph, RequirementType
    from packaging.requirements import Requirement
    from packaging.utils import canonicalize_name
    from packaging.version import Version

    results = {}
    for name, (edges, deletions) in cases()[phase].items():
        graph = DependencyGraph()
        for parent, child in edges:
            package, _, version = parent.partition("==")
            child_name, child_version = child.split("==")
            graph.add_dependency(
                canonicalize_name(package) if parent else None,
                Version(version) if parent else None,
                RequirementType.INSTALL if parent else RequirementType.TOP_LEVEL,
                Requirement(child_name),
                Version(child_version),
            )
        assert all(checks(graph, *reachable(edges, set())).values())
        snapshots = []
        removed = set()
        for node in deletions:
            assert node in reachable(edges, removed)[0]
            package, version = node.split("==")
            graph.remove_dependency(canonicalize_name(package), Version(version))
            removed.add(node)
            snapshots.append(checks(graph, *reachable(edges, removed)))
        results[name] = {key: all(row[key] for row in snapshots) for key in snapshots[0]}
    return results
