"""Locate Python exception evidence in a supplied source snapshot without importing it."""
import ast
from itertools import accumulate
import json
import re
import sys


def phrases(text):
    words = re.findall(r"[a-zA-Z_][a-zA-Z_0-9]*", text.lower())
    return set(zip(words, words[1:], words[2:], words[3:], words[4:]))


def message_parts(node):
    """Recognize literal fragments and simple names in the raised message itself."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        yield node.value
    elif isinstance(node, ast.JoinedStr):
        for part in node.values:
            if isinstance(part, ast.Constant) and isinstance(part.value, str):
                yield part.value
    elif isinstance(node, ast.Name):
        yield node
    elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        yield from message_parts(node.left)
        yield from message_parts(node.right)
    elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
        yield from message_parts(node.left)
    elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        yield from message_parts(node.func.value)


def enclosing(node, parents, kinds):
    while node is not None and not isinstance(node, kinds):
        node = parents.get(node)
    return node


FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
CAPTURE_PATTERNS = tuple(getattr(ast, name) for name in ("MatchAs", "MatchStar", "MatchMapping") if hasattr(ast, name))


def bound_names(nodes):
    names = set()
    pending = list(nodes)
    while pending:
        node = pending.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.add(node.name)
            continue
        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            names.add(node.id)
        elif isinstance(node, ast.arg):
            names.add(node.arg)
        elif isinstance(node, ast.alias):
            names.add(node.asname or node.name.split(".")[0])
        elif isinstance(node, ast.ExceptHandler):
            names.add(node.name)
        elif isinstance(node, CAPTURE_PATTERNS):
            names.add(getattr(node, "name", None) or getattr(node, "rest", None))
        pending.extend(ast.iter_child_nodes(node))
    return names


def candidates(path, content, query):
    # Native source selectors count LF boundaries, including CRLF text.
    if re.search(r"\r(?!\n)", content):
        return
    try:
        module = ast.parse(content)
    except (SyntaxError, ValueError, RecursionError):
        return
    nodes = list(ast.walk(module))
    parents = {child: node for node in nodes for child in ast.iter_child_nodes(node)}
    bindings = {}
    for statement in module.body:
        written = bound_names([statement])
        if "*" in written:
            bindings.clear()
        else:
            for name in written:
                bindings.pop(name, None)
        if not isinstance(statement, (ast.Assign, ast.AnnAssign)):
            continue
        value = statement.value
        if not isinstance(value, ast.Constant) or not isinstance(value.value, str):
            continue
        matches = query & phrases(value.value)
        targets = statement.targets if isinstance(statement, ast.Assign) else [statement.target]
        for target in targets:
            if isinstance(target, ast.Name) and matches:
                bindings[target.id] = (statement, matches)

    locals_by_scope = {}
    for site in nodes:
        if not isinstance(site, ast.Raise) or not isinstance(site.exc, ast.Call) or not site.exc.args:
            continue
        function = enclosing(site, parents, FUNCTION)
        if function is None:
            continue
        parts = list(message_parts(site.exc.args[0]))
        evidence = set()
        for part in parts:
            if isinstance(part, str):
                evidence.update(query & phrases(part))
        referenced = {node.id for node in parts if isinstance(node, ast.Name)}
        names = referenced & bindings.keys()
        scope = function
        while scope is not None and names:
            if scope not in locals_by_scope:
                locals_by_scope[scope] = bound_names(ast.iter_child_nodes(scope))
            names.difference_update(locals_by_scope[scope])
            scope = enclosing(parents.get(scope), parents, FUNCTION)
        origins = []
        for name in sorted(names):
            assignment, matches = bindings[name]
            evidence.update(matches)
            origins.append(assignment)
        if evidence:
            yield len(evidence), (path, function.lineno), site, function, origins, nodes, parents


def coalesce(spans):
    """Fit sorted source intervals to the native three-window limit at minimum gap cost."""
    merged = []
    for lo, hi in sorted(spans):
        if merged and lo <= merged[-1][1] + 1:
            merged[-1] = (merged[-1][0], max(hi, merged[-1][1]))
        else:
            merged.append((lo, hi))
    while len(merged) > 3:
        i = min(range(len(merged) - 1), key=lambda j: merged[j + 1][0] - merged[j][1])
        merged[i:i + 2] = [(merged[i][0], merged[i + 1][1])]
    return merged


def select_windows(match, content, max_lines, max_bytes):
    _, _, site, function, origins, nodes, parents = match
    lines = re.findall(r"[^\n]*\n|[^\n]+$", content)
    line_count = len(lines)
    ends = list(accumulate((len(line.encode("utf-8")) for line in lines), initial=0))
    if site.end_lineno - site.lineno + 1 > max_lines:
        return "line_budget", []
    if ends[site.end_lineno] - ends[site.lineno - 1] > max_bytes:
        return "byte_budget", []
    windows = []

    def consider(lo, hi):
        proposed = coalesce([*windows, (max(1, lo), min(line_count, hi))])
        line_total = sum(end - start + 1 for start, end in proposed)
        byte_total = sum(ends[end] - ends[start - 1] for start, end in proposed)
        if line_total <= max_lines and byte_total <= max_bytes:
            windows[:] = proposed

    consider(site.lineno, site.end_lineno)
    if function.end_lineno - function.lineno + 1 <= 30:
        consider(function.lineno, function.end_lineno)
    else:
        consider(site.lineno - 3, site.end_lineno + 3)
        consider(function.lineno, function.lineno + 1)
    for origin in origins:
        consider(origin.lineno, min(origin.end_lineno, origin.lineno + 11))
    owner = enclosing(function, parents, ast.ClassDef)
    for call in sorted((node for node in nodes if isinstance(node, ast.Call)), key=lambda n: n.lineno):
        target = call.func
        if owner is None:
            matches = isinstance(target, ast.Name) and target.id == function.name
        else:
            matches = (
                isinstance(target, ast.Attribute) and target.attr == function.name
                and isinstance(target.value, ast.Name) and target.value.id in {"self", "cls"}
                and enclosing(call, parents, ast.ClassDef) in (None, owner)
            )
        if matches:
            consider(call.lineno - 3, call.end_lineno + 3)
    return "matched", windows


def locate(files, message, max_lines, max_bytes):
    query = phrases(message)
    match = None
    ambiguous = False
    content = None
    if query:
        for file in files:
            if not file["path"].endswith(".py"):
                continue
            for result in candidates(file["path"], file["content"], query):
                if match is None or result[0] > match[0]:
                    match = result
                    ambiguous = False
                    content = file["content"]
                elif result[0] == match[0] and result[1] != match[1]:
                    ambiguous = True
    if match is None or ambiguous:
        return {"reason": "ambiguous" if ambiguous else "no_match", "windows": []}
    path, _ = match[1]
    reason, windows = select_windows(match, content, max_lines, max_bytes)
    return {"reason": reason, "path": path, "windows": windows}


if __name__ == "__main__":
    packet = json.load(sys.stdin)
    print(json.dumps(locate(packet["files"], packet["message"], packet["maxLines"], packet["maxSelectedBytes"])))
