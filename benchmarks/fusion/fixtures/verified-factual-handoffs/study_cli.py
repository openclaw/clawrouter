import argparse
import json
from pathlib import Path


def run_study(description, load, checked_run, evaluate, models):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("cache", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--expect-sha256")
    args = parser.parse_args()
    result = checked_run(
        load(args.cache),
        args.journal,
        args.mode,
        args.expect_sha256,
        evaluate=evaluate,
        models=models,
    )
    print(json.dumps(result, indent=2, sort_keys=True))
