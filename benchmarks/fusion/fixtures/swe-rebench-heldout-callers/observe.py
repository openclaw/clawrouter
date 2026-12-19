"""Observe a caller contract on an unpacked, trusted upstream source tree."""

import argparse
import importlib
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", choices=("fromager", "isort"))
    parser.add_argument("phase", choices=("public", "withheld"))
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    module = importlib.import_module(
        "dependency_removal" if args.project == "fromager" else "import_comments"
    )
    package_root = args.source.resolve()
    if args.project == "fromager":
        package_root /= "src"
    sys.path.insert(0, str(package_root))
    package = importlib.import_module(args.project)
    assert package_root / args.project in [Path(p).resolve() for p in package.__path__]
    print(json.dumps(module.observe(args.phase), sort_keys=True))


if __name__ == "__main__":
    main()
