"""Replay concrete inputs from four reviewers, then grade selected repairs on sibling records."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from schema_probe import monitor_context, outcome


def read(path):
    return json.loads(path.read_bytes())


def observe(repo, reviewers):
    model, base = monitor_context(repo)
    return {
        row["id"]: outcome(model, {**base, **row["input"]}, "brightness")
        for row in reviewers if row["input"] is not None
    }


def replay(repo, artifacts, reference, reviewers):
    case = read(HERE / "case.json")
    target = repo / case["file"]
    digests = {name: case["expected"][name]["sha256"]
               for name in ("parent", "whole_astra", "whole_deepseek")}

    def install(name):
        source = (artifacts / digests[name]).read_bytes()
        if hashlib.sha256(source).hexdigest() != digests[name]:
            raise ValueError(f"wrong program for {name}")
        target.write_bytes(source)

    def run(*args):
        return json.loads(subprocess.check_output([sys.executable, "-I", "-B", *args], text=True, timeout=30))

    observed = {}
    for name in digests:
        install(name)
        observed[name] = run(__file__, "--observe", repo)

    writers = sorted(("whole_astra", "whole_deepseek"), key=lambda name: case["actors"][name]["costMicros"])
    selected = {}
    for row in reviewers:
        arm, record = row["id"], row["input"]
        # The request changes missing units. An explicitly supplied unit is a preservation control.
        eligible = record is not None and "brightness_unit" in record
        matches = [name for name in writers if eligible and observed[name][arm] == observed["parent"][arm]]
        winner = matches[0] if len(matches) == 1 else writers[0]
        if winner != row["selected"]:
            raise ValueError(f"reviewer selection changed for {arm}")
        selected[arm] = {"distinguished": len(matches) == 1, "selected": winner}

    # Release/reference behavior is available only after all four choices.
    target.write_bytes(reference.read_bytes())
    oracle = run(HERE / "schema_probe.py", repo)["cases"]
    scores = {}
    for name in set(result["selected"] for result in selected.values()):
        install(name)
        cases = run(HERE / "schema_probe.py", repo)["cases"]
        if cases.keys() != oracle.keys() or len(cases) != 60:
            raise ValueError("incomplete scorer")
        scores[name] = {"matrix": sum(cases[k] == oracle[k] for k in oracle),
                        "contrast": sum(cases[k] == oracle[k] for k in oracle if k.startswith("contrast/"))}
    if scores != {"whole_astra": {"matrix": 60, "contrast": 30},
                  "whole_deepseek": {"matrix": 54, "contrast": 27}}:
        raise ValueError("reviewed program grade changed")
    return {"outcomes": observed, "choices": selected, "scores": scores}


if __name__ == "__main__":
    reviewers = read(HERE / "review-inputs.json")["reviewers"]
    if sys.argv[1] == "--observe":
        report = observe(Path(sys.argv[2]), reviewers)
    else:
        report = replay(*map(Path, sys.argv[1:]), reviewers)
    print(json.dumps(report, sort_keys=True))
