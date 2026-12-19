"""Observe calls and values on real Param reactive subscriptions after initialization."""
import json
import sys
from pathlib import Path


def expected_values(a, b, c):
    return (a + b + c, a * b * c, a - b - c, (a + b) / c)


def producer(param, initial, channels):
    class Controls(param.Parameterized):
        a = param.Number()
        b = param.Number()
        c = param.Number()

    controls = Controls(a=initial[0], b=initial[1], c=initial[2])
    calls = []
    updates = {i: [] for i in channels}

    def compute(x, y, z):
        calls.append((x, y, z))
        return {"sum": sum((x, y, z)), "product": (x * z) * y,
                "difference": x - (y + z), "ratio": (y + x) / z}

    names = ("sum", "product", "difference", "ratio")
    shared = param.rx(compute)(controls.param.a, controls.param.b, controls.param.c)
    subscribers = {}
    for i in channels:
        value = shared.rx.pipe(lambda d, k=names[i]: d[k])
        value.rx.watch(updates[i].append)
        subscribers[i] = value
    initial_values = expected_values(*initial)
    if any(value.rx.value != initial_values[i] for i, value in subscribers.items()):
        raise ValueError("incorrect initialization")
    return controls, calls, updates, subscribers


def snapshot(graph):
    return (len(graph[1]), {k: len(v) for k, v in graph[2].items()})


def measure(graph, key, value):
    controls, calls, updates, subscribers = graph
    call_start, update_start = snapshot(graph)
    setattr(controls, key, value)
    triple = (controls.a, controls.b, controls.c)
    expected = expected_values(*triple)
    after_update = len(calls)
    after_reads = [[subscribers[i].rx.value for i in subscribers] for _ in range(2)]
    return {
        "dispatchCalls": len(calls[call_start:after_update]),
        "warmReadCalls": len(calls) - after_update,
        "correctInputs": all(args == triple for args in calls[call_start:]),
        "correctValues": all(row == [expected[i] for i in subscribers] for row in after_reads),
        "correctEvents": all(updates[i][offset:] == [expected[i]] for i, offset in update_start.items()),
    }


def observe(param):
    results = {}
    for name, channels, changes in [
        ("one", (0,), [("a", 5)]),
        ("four", (0, 1, 2, 3), [("a", 5)]),
        ("return", (0, 1, 2, 3), [("a", 5), ("b", 7), ("a", 1)]),
        ("reverse", (3, 2, 1, 0), [("c", 6), ("a", 5)]),
    ]:
        graph = producer(param, (1, 2, 3), channels)
        results[name] = [measure(graph, *change) for change in changes]
    left = producer(param, (1, 2, 3), (0, 1, 2, 3))
    right = producer(param, (7, 5, 4), (3, 2, 1, 0))
    results["two"] = []
    for active, other, key, value in [(left, right, "a", 5), (right, left, "c", 8), (left, right, "b", 7)]:
        untouched = snapshot(other)
        obs = measure(active, key, value)
        obs["independent"] = snapshot(other) == untouched
        results["two"].append(obs)
    return results


if __name__ == "__main__":
    checkout = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(checkout))
    import param
    if not Path(param.__file__).resolve().is_relative_to(checkout / "param"):
        raise RuntimeError("wrong Param source")
    print(json.dumps(observe(param), sort_keys=True))
