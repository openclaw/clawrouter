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
NATIVE_SUBJECTS = ("management", "econometrics", "public_relations")


def check(blob, source):
    if (
        len(blob) != source["size"]
        or hashlib.sha256(blob).hexdigest() != source["sha256"]
    ):
        raise ValueError("source size or digest mismatch")


def fetch_file(dest, source, url):
    if dest.exists():
        check(dest.read_bytes(), source)
        return
    with urllib.request.urlopen(url, timeout=40) as response:
        blob = response.read(source["size"] + 1)
    check(blob, source)
    with tempfile.NamedTemporaryFile(dir=dest.parent) as out:
        out.write(blob)
        out.flush()
        try:
            os.link(out.name, dest)
        except FileExistsError:
            check(dest.read_bytes(), source)


def fetch(cache, arc=False, *, hellaswag=False, truthfulqa=False, native_gold=False):
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    if arc or hellaswag or truthfulqa:
        manifest = next(
            name
            for use, name in (
                (arc, "arc-sources.json"),
                (hellaswag, "hellaswag-sources.json"),
                (truthfulqa, "truthfulqa-sources.json"),
            )
            if use
        )
        for name, source in json.loads(
            MANIFEST.with_name(manifest).read_bytes()
        ).items():
            fetch_file(cache / name, source, source["url"])
        return
    for model, entry in json.loads(MANIFEST.read_text()).items():
        if native_gold and model != "gold":
            continue
        for subject, source in entry["files"].items():
            if native_gold and subject not in NATIVE_SUBJECTS:
                continue
            url = "https://huggingface.co/datasets/{}/resolve/{}/{}".format(
                entry["repo"], entry["revision"], urllib.parse.quote(source["path"])
            )
            fetch_file(cache / f"{model}-{subject}.parquet", source, url)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--arc", action="store_true")
    group.add_argument("--hellaswag", action="store_true")
    group.add_argument("--truthfulqa", action="store_true")
    group.add_argument(
        "--native-gold",
        action="store_true",
        help="only the three answer keys for the native reader study",
    )
    args = parser.parse_args()
    fetch(
        args.cache,
        args.arc,
        hellaswag=args.hellaswag,
        truthfulqa=args.truthfulqa,
        native_gold=args.native_gold,
    )
