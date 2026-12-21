"""Freeze the second-variant cases and generate model packets only on local search misses."""

import argparse
import json
from hashlib import sha256
from pathlib import Path

from cohort import encoded, packet
from fusion_formula_recovery import recover_with_model
from source import inventory, source_file
from transfer import ARCHIVE, release_inputs, screen, signatures

EQUITY_REPO = "Charlie-Hill/Financial-Models"
EQUITY_REV = "9de2e6bb6124aa3c07e7dd57666bdc8b159cb053"


def equity_inputs(cache, *, remainder=False):
    tree = inventory(cache, EQUITY_REPO, EQUITY_REV)
    candidates = sorted(
        (
            sha256(("formula-equity-v1/" + obj["sha"]).encode()).hexdigest(),
            p,
            obj["sha"],
        )
        for p, obj in tree.items()
        if p.lower().endswith(".xlsx")
        and not Path(p).name.startswith("~$")
        and obj["size"] <= 1024 * 1024
    )
    blobs = {}
    for _, name, blob in candidates:
        blobs.setdefault(blob, name)
    selected = list(blobs.items())[32:] if remainder else list(blobs.items())[:32]
    assert len(selected) == (128 if remainder else 32)
    data = {}
    raw = f"https://raw.githubusercontent.com/{EQUITY_REPO}/{EQUITY_REV}/"
    for blob, name in selected:
        data["equity-" + blob] = source_file(
            cache, tree, name, "out", ".xlsx", raw
        ).read_bytes()
    return data


def prepare(cache, pilot, transfer, source, prior_equity=None):
    pins = json.loads(Path(__file__).with_name("cohorts.json").read_bytes())
    prior = []
    sources = [("pilot", pilot), ("transfer", transfer)]
    if source == "equity-remainder":
        if prior_equity is None:
            raise ValueError("The first equity cohort is required for overlap checks")
        sources.append(("deferred", prior_equity))
    for name, path in sources:
        data = path.read_bytes()
        assert sha256(data).hexdigest() == pins[name]["cohort"]
        prior.extend(json.loads(data))
    ids = {r["id"] for r in prior}
    books = {r["source"] for r in prior}
    rows = set().union(*(signatures(r) for r in prior))
    if source in ("equity", "equity-remainder"):
        inputs = equity_inputs(cache, remainder=source == "equity-remainder")
        assert ids.isdisjoint(inputs)
        return screen(inputs, books, rows, limit=None)
    return screen(release_inputs(cache / ARCHIVE, ids, 2), books, rows)


def queue(cases):
    visible = []
    selections = []
    for case in cases:

        def request(case=case):
            visible.append({"id": case["id"], "packet": packet(case)})

        selected = recover_with_model(case["examples"], request)
        selections.append(
            {
                "id": case["id"],
                "source": case["source"],
                "model_requested": selected["model_called"],
                "search_hash": sha256(encoded(selected["formula"])).hexdigest()
                if selected["formula"]
                else None,
            }
        )
    return selections, visible


def save_dispatch(folder, cases):
    decisions, visible = queue(cases)
    folder.mkdir(exist_ok=True, mode=0o700)
    for name, rows in [
        ("cohort", cases),
        ("decisions", decisions),
        ("visible", visible),
    ]:
        raw = encoded(rows)
        path = folder / (name + ".json")
        if path.exists():
            assert path.read_bytes() == raw
        else:
            with path.open("xb") as f:
                f.write(raw)
        print(name, len(rows), sha256(raw).hexdigest())


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for field in ("cache", "pilot", "transfer", "folder"):
        p.add_argument(field, type=Path)
    p.add_argument(
        "--source",
        choices=["second-instance", "equity", "equity-remainder"],
        required=True,
    )
    p.add_argument("--prior-equity", type=Path)
    a = p.parse_args()
    cases = prepare(a.cache, a.pilot, a.transfer, a.source, a.prior_equity)
    save_dispatch(a.folder, cases)
