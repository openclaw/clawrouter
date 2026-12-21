"""Fetch the public prompts and submitted workbooks for the pinned SheetXL run."""

import argparse
import concurrent.futures
import hashlib
import json
import os
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

REPO = "sheetxl/benchmarks-spreadsheetbench"
REV = "45abb2aeb059e42f44885ffb90b2ba722301b2c4"
PREFIX = "verified_400/"
RAW = f"https://raw.githubusercontent.com/{REPO}/{REV}/"


def git_blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def fetch(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                return response.read()
        except (TimeoutError, urllib.error.URLError) as exc:
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in (
                429,
                500,
                502,
                503,
                504,
            ):
                raise
            if attempt == 2:
                raise
            time.sleep(1 + attempt)


def write_cache(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def inventory(root, repo=REPO, revision=REV):
    path = root / (
        "tree.json" if (repo, revision) == (REPO, REV) else f"tree-{revision}.json"
    )
    if not path.exists():
        write_cache(
            path,
            fetch(
                f"https://api.github.com/repos/{repo}/git/trees/{revision}?recursive=1"
            ),
        )
    tree = json.loads(path.read_bytes())
    if tree["sha"] != revision or tree["truncated"]:
        raise ValueError("Wrong or incomplete source tree")
    return {v["path"]: v for v in tree["tree"] if v["type"] == "blob"}


def source_file(root, tree, name, kind, suffix, raw=RAW):
    obj = tree[name]
    path = root / (kind + "-" + obj["sha"] + suffix)
    if path.exists():
        data = path.read_bytes()
    else:
        data = fetch(raw + quote(name))
        if len(data) != obj["size"] or git_blob(data) != obj["sha"]:
            raise ValueError("Downloaded blob mismatch for " + name)
        write_cache(path, data)
    if len(data) != obj["size"] or git_blob(data) != obj["sha"]:
        raise ValueError("Cached blob mismatch for " + name)
    return path


def source_ids(tree):
    ids = sorted(
        k.split("/")[2]
        for k in tree
        if k.startswith(PREFIX + "logs/") and k.endswith("/prompt.md")
    )
    if len(ids) != 400 or len(set(ids)) != 400:
        raise ValueError("Expected 400 distinct prompts")
    return ids


def get_task(root, tree, task):
    prompt = source_file(root, tree, PREFIX + f"logs/{task}/prompt.md", "prompt", ".md")
    output = PREFIX + f"outputs/{task}-output.xlsx"
    return prompt, source_file(
        root, tree, output, "out", ".xlsx"
    ) if output in tree else None


ARCHIVE_URL = "https://raw.githubusercontent.com/RUCKBReasoning/SpreadsheetBench/49b73a94775fb489063f60ca1865e3a650079a79/data/spreadsheetbench_verified_400.tar.gz"
ARCHIVE_SHA = "10ef893dd29cb13ab97143ea787e68cdc9574a13873ab9a54e50b31dc03fc949"


def verified_archive(root):
    path = root / "spreadsheetbench_verified_400.tar.gz"
    data = path.read_bytes() if path.exists() else fetch(ARCHIVE_URL)
    if hashlib.sha256(data).hexdigest() != ARCHIVE_SHA:
        raise ValueError("Wrong Verified-400 archive")
    if not path.exists():
        write_cache(path, data)
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    root = parser.parse_args().cache
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    tree = inventory(root)
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        pairs = list(
            pool.map(lambda task: get_task(root, tree, task), source_ids(tree))
        )
    print(
        len(pairs),
        "prompts;",
        sum(out is not None for _, out in pairs),
        "delivered workbooks",
    )
