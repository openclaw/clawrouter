"""Generate supplemental public documents using only the first supplied example."""

import copy

import jmespath

from corpus import encode


def target_paths(value):
    paths = [()]
    queue = [((), value)]
    seen_depth = set()
    while queue and len(paths) < 5:
        prefix, node = queue.pop(0)
        if len(prefix) > 5:
            continue
        if isinstance(node, dict):
            children = list(node.items())[:3]
        elif isinstance(node, list):
            children = list(enumerate(node[:1]))
        else:
            continue
        for k, v in children:
            path = (*prefix, k)
            kind = (len(path), type(v))
            if kind not in seen_depth and len(paths) < 5:
                paths.append(path)
                seen_depth.add(kind)
            if isinstance(v, (list, dict)):
                queue.append((path, v))
    return paths


def probes(compiled, public_input):
    result = []
    seen = set()
    # Each candidate carries a distinct marker; reference evaluation accounts for it.
    for i, path in enumerate(target_paths(public_input)):
        for j, replacement in enumerate((None, [], {}, [None, {}, False], False)):
            if path:
                value = copy.deepcopy(public_input)
                parent = value
                for k in path[:-1]:
                    parent = parent[k]
                parent[path[-1]] = replacement
            else:
                value = copy.deepcopy(replacement)
            field = "__clawrouter_query_probe__"
            if isinstance(value, dict):
                while field in value:
                    field += "_"
                value[field] = [i, j]
            elif isinstance(value, list):
                value.append({field: [i, j]})
            else:
                # Keep the root type of scalar-only probes representably distinct.
                continue
            encoded = encode(value)
            if encoded in seen:
                continue
            seen.add(encoded)
            try:
                expected = compiled.search(value)
            except jmespath.exceptions.JMESPathError:
                continue
            result.append({"input": value, "expected": expected})
    return result
