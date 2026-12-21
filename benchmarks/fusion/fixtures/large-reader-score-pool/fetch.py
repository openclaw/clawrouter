"""Retrieve the pinned public score archives. Verified local files are reused."""

import argparse
import hashlib
import json
import os
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

MANIFEST = Path(__file__).with_name("sources.json")


def check(blob, source):
    if (
        len(blob) != source["size"]
        or hashlib.sha256(blob).hexdigest() != source["sha256"]
    ):
        raise ValueError("source size or digest mismatch")


def fetch(cache):
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    for model, entry in json.loads(MANIFEST.read_text()).items():
        for subject, source in entry["files"].items():
            dest = cache / f"{model}-{subject}.parquet"
            if dest.exists():
                check(dest.read_bytes(), source)
                continue
            url = "https://huggingface.co/datasets/{}/resolve/{}/{}".format(
                entry["repo"], entry["revision"], urllib.parse.quote(source["path"])
            )
            with urllib.request.urlopen(url, timeout=40) as response:
                blob = response.read(source["size"] + 1)
            check(blob, source)
            with tempfile.NamedTemporaryFile(dir=cache) as out:
                out.write(blob)
                out.flush()
                try:
                    os.link(out.name, dest)
                except FileExistsError:
                    check(dest.read_bytes(), source)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    fetch(parser.parse_args().cache)
