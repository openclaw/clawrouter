"""Emit the recorded incremental patch against its stage anchor."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent


def revision(name):
    meta = json.loads((HERE / "study.json").read_bytes())
    if name == "O0":
        delta = json.loads((HERE / "anchor.json").read_bytes())[name].encode()
        expected = meta["archive"][name]["patch_sha256"]
    else:
        stage, arm = name.split("/")
        delta = json.loads((HERE / "revisions.json").read_bytes())[name].encode()
        expected = meta["stages"][stage]["arms"][arm]["delta_sha256"]
    if hashlib.sha256(delta).hexdigest() != expected:
        raise ValueError(f"revision hash mismatch for {name}")
    return delta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name", choices=["O0", *json.loads((HERE / "revisions.json").read_bytes())])
    sys.stdout.buffer.write(revision(parser.parse_args().name))
