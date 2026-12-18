"""Print a frozen candidate as a SWE-bench prediction or show its measured grades."""

import argparse
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load():
    data = json.loads((HERE / "predictions.json").read_text())
    hashes = {
        name: hashlib.sha256(patch.encode()).hexdigest()
        for name, patch in data["patches"].items()
    }
    if hashes != data["sha256"]:
        raise ValueError("patch digest mismatch")
    study = json.loads((HERE / "study.json").read_text())
    if data["patches"].keys() != study["results"].keys():
        raise ValueError("variant coverage differs")
    return study, data["patches"]


def main():
    study, patches = load()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variant", choices=sorted(patches))
    args = parser.parse_args()
    if args.variant:
        print(
            json.dumps(
                {
                    "instance_id": study["issue"],
                    "model_name_or_path": "fusion-wtforms-" + args.variant,
                    "model_patch": patches[args.variant],
                }
            )
        )
        return
    application = json.loads((HERE / "action-results.json").read_text())
    for name, result in study["results"].items():
        counts = application.get(name)
        score = (
            "not runnable"
            if counts is None
            else f"{len(counts['passed'])}/{len(counts['passed']) + len(counts['failed'])}"
        )
        print(
            f"{name:22} {result['kind']:10} registered {result['registered_passed']}/{result['registered_total']}"
            f"  collected {result['registered_collected']:2}  application {score}"
        )


if __name__ == "__main__":
    main()
