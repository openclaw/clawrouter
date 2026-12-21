"""Verify or acquire the small public compliance files and the pinned native jq binary."""

import argparse
import hashlib
import json
from pathlib import Path
import urllib.request

HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / "sources.json").read_bytes())


def verify(name, data):
    pin = SOURCES[name]
    if "blob" in pin:
        envelope = f"blob {len(data)}\0".encode() + data
        valid = hashlib.sha1(envelope, usedforsecurity=False).hexdigest() == pin["blob"]
    else:
        valid = hashlib.sha256(data).hexdigest() == pin["sha256"]
    if not valid or len(data) != pin["bytes"]:
        raise ValueError(f"unexpected source bytes: {name}")


def prepare(cache, fetch=False):
    if fetch:
        cache.mkdir(parents=True, exist_ok=True)
    for name, pin in SOURCES.items():
        path = cache / name
        if not path.exists() and fetch:
            with urllib.request.urlopen(pin["url"], timeout=30) as response:
                data = response.read(pin["bytes"] + 1)
            verify(name, data)
            with path.open("xb") as handle:
                handle.write(data)
            if name == "jq-linux-arm64":
                path.chmod(0o755)
        verify(name, path.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    prepare(args.cache, args.fetch)
