"""This module is appended to the pinned source only inside the isolated grader."""

import sys
from collections import deque


def _preview(value):
    kind = type(value).__name__
    if type(value) in (bool, int, float, str, type(None)):
        return repr(value)[:48]
    if isinstance(value, (list, tuple)):
        prefix = ", ".join(
            repr(v)[:28]
            if type(v) in (bool, int, float, str, type(None))
            else type(v).__name__
            for v in value[:3]
        )
        return f"{kind}[{len(value)}]({prefix})"[:80]
    return kind


def trace_call(method, attrs, observe, case):
    target = method.__code__
    first = []
    last = deque(maxlen=6)
    count = 0
    states = {}

    def record(frame, event, arg):
        nonlocal count
        if frame.f_code is not target:
            return None
        if event == "call":
            states[id(frame)] = {}
        local = states[id(frame)]
        snapshot = {k: _preview(v) for k, v in frame.f_locals.items() if k != "self"}
        obj = frame.f_locals.get("self")
        if obj is not None:
            snapshot.update(
                {"self." + k: _preview(v) for k, v in vars(obj).items() if k in attrs}
            )
        delta = {k: v for k, v in sorted(snapshot.items()) if local.get(k) != v}
        states[id(frame)] = snapshot
        row = [event, frame.f_lineno - target.co_firstlineno + 1, delta]
        if event == "return":
            row.append(_preview(arg))
            del states[id(frame)]
        count += 1
        if len(first) < 14:
            first.append(row)
        else:
            last.append(row)
        return record

    sys.settrace(record)
    try:
        result = observe(case)
    finally:
        sys.settrace(None)
    return {"outcome": result, "events": count, "head": first, "tail": list(last)}
