"""Observe reactive async fan-out while the producer is held at an explicit event."""
import asyncio
import json
from pathlib import Path
import sys


async def settle():
    for _ in range(40):
        await asyncio.sleep(0)


async def sample(param, style, scenario):
    class Model(param.Parameterized):
        n = param.Integer(2)

    model = Model()
    gates = {2: asyncio.Event(), 7: asyncio.Event()}
    starts = []
    completed = []
    cancelled = []

    async def compute(n):
        starts.append(n)
        try:
            await gates[n].wait()
        except asyncio.CancelledError:
            cancelled.append(n)
            raise
        completed.append(n)
        return (n + 10, n * 3, n * n, 100 - n)

    if style == "pipe":
        shared = model.param.n.rx.pipe(compute)
    else:
        shared = param.rx(param.bind(compute, model.param.n))

    def attach(index):
        return shared.rx.pipe(lambda values: values[index])

    subs = [attach(i) for i in range(2 if scenario == "late" else 4)]

    def read():
        values = [s.rx.value for s in subs]
        return [v if isinstance(v, (float, int, str)) or v is None else type(v).__name__ for v in values]

    read()
    await settle()
    first = list(starts)
    if scenario == "late":
        subs.extend(attach(i) for i in (2, 3))
        read()
        await settle()
    read()
    await settle()
    waiting = list(starts)
    before = []
    completed_before_reads = []
    if scenario == "overlap":
        model.n = 7
        read()
        await settle()
    gates[7 if scenario == "overlap" else 2].set()
    await settle()
    for _ in range(4):
        completed_before_reads.append(list(completed))
        before.append(read())
        await settle()
    if scenario == "late":
        model.n = 7
        read()
        await settle()
    gates[2 if scenario == "overlap" else 7].set()
    await settle()
    final_values = read()
    await settle()
    stable_values = read()
    return {
        "initialStarts": first,
        "waitingStarts": waiting,
        "starts": starts,
        "completed": completed,
        "cancelled": cancelled,
        "completedBeforeReads": completed_before_reads,
        "readsBeforeReleaseOrChange": before,
        "finalValues": final_values,
        "stableValues": stable_values,
    }


if __name__ == "__main__":
    checkout = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(checkout))
    import param
    if not Path(param.__file__).resolve().is_relative_to(checkout / "param"):
        raise RuntimeError("wrong Param source")
    observations = {
        style + "/" + scenario: asyncio.run(sample(param, style, scenario))
        for style in ("pipe", "callable") for scenario in ("late", "overlap")
    }
    print(json.dumps(observations, sort_keys=True))
