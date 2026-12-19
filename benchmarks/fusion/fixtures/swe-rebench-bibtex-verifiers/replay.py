"""Verify the frozen BibTeX observations or compare a new parser run."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import sys

from bib_probe import examples


ROOT = Path(__file__).resolve().parent
ACTORS = ("parent", "direct", "neutral", "grounded", "reference")


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def verify_observations(actor, observations, manifest):
    cases = examples()
    if observations.keys() != cases.keys():
        raise ValueError(f"{actor}: different case inventory")
    for name, (_, expected) in cases.items():
        observed = observations[name]
        if set(observed) != {"blocks", "pass"} or observed["pass"] is not (observed["blocks"] == expected):
            raise ValueError(f"{actor}: inconsistent verdict for {name}")
    if digest(observations) != manifest["actors"][actor]["observation_sha256"]:
        raise ValueError(f"{actor}: observed parser output changed")
    return sum(row["pass"] for row in observations.values())


def score():
    manifest = json.loads((ROOT / "run.json").read_bytes())
    observations = json.loads((ROOT / "observations.json").read_bytes())
    released = ROOT / "released.csv"
    if hashlib.sha256(released.read_bytes()).hexdigest() != manifest["released_csv_sha256"]:
        raise ValueError("released grades changed")
    with released.open(newline="") as source:
        rows = list(csv.DictReader(source))
    scores = {}
    for actor in ACTORS:
        passed = verify_observations(actor, observations[actor], manifest)
        scores[actor] = {group: sum(row[actor] == "passed" for row in rows if row["group"] == group)
                         for group in ("target", "preservation")}
        scores[actor]["documents"] = passed
    return scores


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--verify", choices=ACTORS, help="read a fresh bib_probe JSON result from stdin")
    options.add_argument("--patch", choices=("direct", "neutral", "grounded"), help="print a patch for the pinned parent")
    args = parser.parse_args()
    manifest = json.loads((ROOT / "run.json").read_bytes())
    if args.verify:
        print(verify_observations(args.verify, json.load(sys.stdin), manifest), "documents passed")
    elif args.patch:
        print(manifest["patches"][args.patch], end="")
    else:
        print(json.dumps(score(), indent=2))
