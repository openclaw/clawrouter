"""Compare scheduler.attach with manual registration on an actual Ignite Engine."""
import argparse
import itertools
import json
import sys
from pathlib import Path

EVENTS = ("default", "started", "completed", "filtered", "custom", "combined", "combined_filtered")
LIFECYCLES = ("plain", "twice", "remove")
FAULTS = ("ignore_event", "drop_filter", "return_handle", "wrap_handler")
BASELINE = (("default", "plain", False), ("filtered", "remove", False), ("combined", "plain", True))


def register(engine, scheduler, event, case, variant):
    if variant == "candidate":
        return scheduler.attach(engine) if case == "default" else scheduler.attach(engine, event)
    from ignite.engine import Events
    if variant == "ignore_event" or variant == "drop_filter" and case == "filtered":
        event = Events.ITERATION_STARTED
    elif variant == "drop_filter" and case == "combined_filtered":
        event = Events.ITERATION_STARTED | Events.EPOCH_COMPLETED
    handler = (lambda e: scheduler(e)) if variant == "wrap_handler" else scheduler
    handle = engine.add_event_handler(event, handler)
    return handle if variant == "return_handle" else None


def execute(case, variant, before_removal=False):
    import torch
    from ignite.engine import Engine, Events
    from ignite.handlers import PiecewiseLinear

    event_name, lifecycle, history = case
    parameter = torch.nn.Parameter(torch.zeros(1))
    optimizer = torch.optim.SGD([parameter], lr=1.0)
    scheduler = PiecewiseLinear(optimizer, "lr", [(0, 0.125), (15, 2.0)], save_history=history)
    observed = []

    def step(engine, _):
        engine.fire_event("tick")
        observed.append(optimizer.param_groups[0]["lr"])

    engine = Engine(step)
    engine.register_events("tick")
    choices = {
        "default": Events.ITERATION_STARTED, "started": Events.ITERATION_STARTED,
        "completed": Events.ITERATION_COMPLETED, "filtered": Events.ITERATION_STARTED(every=2),
        "custom": "tick", "combined": Events.ITERATION_STARTED | Events.EPOCH_COMPLETED,
        "combined_filtered": Events.ITERATION_STARTED(every=2) | Events.EPOCH_COMPLETED,
    }
    event = choices[event_name]
    returns = [register(engine, scheduler, event, event_name, variant) is None]
    if lifecycle == "twice":
        returns.append(register(engine, scheduler, event, event_name, variant) is None)
    if lifecycle == "remove":
        if before_removal:
            engine.run([0, 1, 2], max_epochs=1)
        from ignite.engine import EventsList
        for one in event if isinstance(event, EventsList) else (event,):
            engine.remove_event_handler(scheduler, one)
    engine.run([0, 1, 2], max_epochs=2)
    return {"none": returns, "steps": scheduler.event_index, "lr_at_step": observed,
            "final_lr": optimizer.param_groups[0]["lr"], "history": getattr(engine.state, "param_history", None)}


def grid():
    return itertools.product(EVENTS, LIFECYCLES, (False, True))


def observations(variant, before_removal=False):
    results = {}
    for event, life, history in grid():
        case = (event, life, history)
        try:
            result = {"ok": execute(case, variant, before_removal)}
        except Exception as exc:
            result = {"error": type(exc).__name__, "detail": str(exc)}
        results[case_id(case)] = result
    return results


def case_id(case):
    return f"{case[0]}/{case[1]}/{'history' if case[2] else 'no_history'}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("variant", choices=("manual", "candidate", *FAULTS))
    parser.add_argument("--before-removal", action="store_true",
                        help="also exercise removal cases for one epoch before removing the handler")
    args = parser.parse_args()
    root = args.checkout.resolve()
    sys.path.insert(0, str(root))
    import ignite
    if Path(ignite.__file__).resolve().parent != root / "ignite":
        raise RuntimeError("unexpected Ignite checkout")
    print(json.dumps(observations(args.variant, args.before_removal), sort_keys=True, allow_nan=False))
