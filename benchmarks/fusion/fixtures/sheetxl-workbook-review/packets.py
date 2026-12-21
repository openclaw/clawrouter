"""Prepare identical private evidence for both local reviewers before collecting decisions."""

import argparse
import json
import re
from pathlib import Path

from audit import Verified, digest, prompt_fields
from source import PREFIX, get_task, inventory, source_file
from workbook import Workbook, targets, xy


def order(task):
    return digest(("workbook-audit-v1/" + task).encode())


SEAL = "f427ae050d36e552a6efe50edfb87cb396bce1fc3e3fee72023294e64f4eb343"


def select(rows, grades):
    eligible = sorted(
        (r for r in rows if "exclude" not in r), key=lambda r: order(r["id"])
    )
    compact = [r for r in eligible if r["count"] <= 16]
    blind = [r for r in eligible if r["new_error"]]
    for state, limit in [(True, 4), (False, 8)]:
        blind.extend(
            [
                r
                for r in compact
                if bool(r["uncached_formula"]) == state and r not in blind
            ][:limit]
        )
    unseen = [r for r in compact if r not in blind]
    failed = [r for r in unseen if grades[r["id"]] == 0][:8]
    controls = [r for r in unseen if grades[r["id"]] == 1]
    paired = []
    for r in failed:
        best = min(
            controls, key=lambda c: (abs(c["count"] - r["count"]), order(c["id"]))
        )
        paired.extend([r, best])
        controls.remove(best)
    return {
        r["id"]: stage
        for stage, group in [("blind", blind), ("enriched", paired)]
        for r in group
    }


def compact_cell(c):
    value = None if c.value is None else str(c.value)
    if value is not None and len(value) > 110:
        value = value[:109] + "…"
    if c.formula is None:
        return value
    f = c.formula
    return {"value": value, "formula": f if len(f) <= 170 else f[:169] + "…"}


def size(value):
    return len(json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode())


def packet(task, source, root, tree):
    prompt, output = get_task(root, tree, task)
    instruction, _, pos = prompt_fields(prompt)
    a, b = Workbook(source.book(task, "init")), Workbook(output.read_bytes())
    try:
        coords = targets(pos, a.sheets, b.sheets)
        if len(coords) > 16:
            errors = [c for c in coords if b.cell(*c).kind == "e"][:5]
            shown = list(dict.fromkeys([*coords[:3], *errors, *coords[-3:]]))
        else:
            shown = coords
        target = [
            {
                "sheet": s,
                "cell": c,
                "before": compact_cell(a.cell(s, c)),
                "after": compact_cell(b.cell(s, c)),
            }
            for s, c in shown
        ]
        body = {
            "instruction": instruction,
            "target_range": pos,
            "target_count": len(coords),
            "shown_targets": target,
            "input_context": [],
        }
        # Prioritize direct references on the target sheet, then its nearby source rows and headers.
        mentioned = {}
        for s, c in shown:
            f = b.cell(s, c).formula or ""
            mentioned.setdefault(s, set()).update(
                x.replace("$", "").upper()
                for x in re.findall(
                    r"(?<![A-Za-z0-9_!])\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,5}(?![A-Za-z0-9_])",
                    f,
                )
            )
        by_sheet = {}
        for s, c in shown:
            by_sheet.setdefault(s, []).append(xy(c))
        candidates = []
        for s in a.sheets:
            points = by_sheet.get(s, [])
            for c, cell in a.sheet(s).items():
                if (s, c) in shown:
                    continue
                x, y = xy(c)
                if not points and y > 2:
                    continue
                near = min(
                    (abs(x - x0) + abs(y - y0) for x0, y0 in points), default=1000
                )
                cls = (
                    0
                    if c in mentioned.get(s, set())
                    else 1
                    if y == 1 and points
                    else 2
                    if points and near <= 6
                    else 3
                    if y == 1
                    else 4
                )
                candidates.append(((cls, near, y, x, s), s, c, cell))
        initial = size(body)
        if initial > 9000:
            raise ValueError("Target evidence too large: " + task)
        allowance = max(0, 5200 - initial)
        for _, s, c, v in sorted(candidates, key=lambda r: r[0]):
            entry = [s, c, compact_cell(v)]
            cost = size(entry) + 1
            if cost <= allowance:
                body["input_context"].append(entry)
                allowance -= cost
            if allowance < 24:
                break
        return body
    finally:
        a.close()
        b.close()


def prepare(root, observations):
    raw = observations.read_bytes()
    if digest(raw) != SEAL:
        raise ValueError("Unqualified observation file")
    rows = [json.loads(l) for l in raw.splitlines()]
    tree, source = inventory(root), Verified(root)
    published = json.loads(
        source_file(
            root, tree, PREFIX + "eval_single_sheetxl.json", "grade", ".json"
        ).read_bytes()
    )
    groups = select(rows, {str(r["id"]): r["hard_restriction"] for r in published})
    try:
        return [
            {
                "id": task,
                "group": groups[task],
                "packet": packet(task, source, root, tree),
            }
            for task in sorted(groups, key=order)
        ]
    finally:
        source.tar.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("cache", type=Path)
    p.add_argument("observations", type=Path)
    p.add_argument("destination", type=Path)
    a = p.parse_args()
    prepared = prepare(a.cache, a.observations)
    raw = json.dumps(prepared, ensure_ascii=False, separators=(",", ":")).encode()
    with a.destination.open("xb") as f:
        f.write(raw)
    print(
        "packets",
        len(prepared),
        "by group",
        {g: sum(r["group"] == g for r in prepared) for g in ("blind", "enriched")},
        "max bytes",
        max(size(r["packet"]) for r in prepared),
        "seal",
        digest(raw),
    )
