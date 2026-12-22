"""Replay the actual shipped caller and time its native stages on a stratified sample."""

import argparse
import json
import time
from functools import partial
from pathlib import Path

from draws import key, program
from format_sensitivity import span
from grade import execute, passes
from informed_direct import informed_request
from migrate import migrate, verified_filter
from sdk_direct import controls
from sdk_grade import case_groups, library_sources
from sdk_panel import STRATA, frozen, rank
from sdk_score import DIRECT, ORDERS, align, decisions, load


def replay_writer(task, *, request_id, calls, record):
    if key(informed_request(task)) != request_id:
        raise ValueError("actual caller would dispatch a different request")
    calls.append(request_id)
    return program(record)


def check(cache, sdk):
    rows = frozen(sdk)
    seal, records = controls(cache, rows, "replay")
    direct = load("sdk-direct-grades.json")
    if direct["seal"] != seal:
        raise ValueError("different control receipts")
    aligned = align(load("sdk-panel.json"), load("sdk-library-grades.json"), direct)
    grades = {m["id"]: s for m, s, _ in aligned}
    sources = list(library_sources().values())
    sample = []
    for s in STRATA:
        sample.extend(
            sorted(
                (r for r in rows if r["control"] and r["stratum"] == s),
                key=lambda r: rank("caller", r["id"]),
            )[:2]
        )
    report = []
    for row in sample:
        i = row["id"]
        request_id, record = records[i]
        groups = case_groups(row)
        documents = [c["input"] for c in row["public"]]
        for strict in (False, True):
            public = groups[0] + (groups[1] if strict else [])
            for route in ("shipped", "lookupFirst", "direct"):
                calls = []

                writer = partial(
                    replay_writer, request_id=request_id, calls=calls, record=record
                )
                start = time.monotonic()
                if route in ORDERS:
                    answer = migrate(
                        cache,
                        row["expression"],
                        documents,
                        sources,
                        fallback=writer,
                        stress=strict,
                        lookup_first=route == "lookupFirst",
                    )
                    lead = decisions(grades[i], ORDERS[route], strict)
                else:
                    raw = writer(row)
                    answer = verified_filter(cache, [raw, span(raw)], public)
                    lead = None
                elapsed = time.monotonic() - start
                selected = lead or decisions(grades[i], DIRECT, strict)
                if (answer is None) != (selected is None) or len(calls) != int(
                    lead is None
                ):
                    raise AssertionError("caller differs from offline selection")
                if answer is not None:
                    held = [case for group in groups[2:] for case in group]
                    observed = execute(cache, [(answer, held)])[0]
                    actual = "".join(
                        "1" if passes(v, c) else "0"
                        for v, c in zip(observed, held, strict=True)
                    )
                    if actual != "".join(grades[i][selected][2:]):
                        raise AssertionError("caller differs on held outcomes")
                report.append(
                    {
                        "id": i,
                        "strict": strict,
                        "route": route,
                        "selected": selected,
                        "calls": len(calls),
                        "nativeSeconds": round(elapsed, 3),
                        "modelSeconds": round(record["elapsed_ns"] / 1e9, 3)
                        if calls
                        else 0,
                    }
                )
    return report


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("sdk", type=Path)
    a = p.parse_args()
    print(json.dumps(check(a.cache, a.sdk), indent=2))
