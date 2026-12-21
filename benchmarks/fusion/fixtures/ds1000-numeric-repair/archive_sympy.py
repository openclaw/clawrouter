"""Recheck the one archived submission that requires an optional SymPy runtime."""

import argparse
import hashlib
import json
from pathlib import Path

from direct_pair import complete
from numeric_study import batch_item, delivered, read, record

# numeric_study installs the shared grader's import path.
# isort: split
from matched_report import postprocessor
from replay import MODELS, grade, pinned

TREES = {
    "sympy": "fffd65395f7ad0a2f54ade5646151d4926208b07b5b272bc77f32c99f754fd6d",
    "mpmath": "37e0f81c43a3aeffe98d83a0c3b600ce3907987cc3740974d52007a32083015b",
}


def verify_tree(root):
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*"), key=lambda p: p.relative_to(root).as_posix()):
        if path.is_symlink():
            raise ValueError("unexpected symlink in package tree")
        if path.is_file():
            digest.update(path.relative_to(root).as_posix().encode() + b"\0")
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    if digest.hexdigest() != TREES[root.name]:
        raise ValueError(f"unexpected {root.name} package contents")


def supplement(cache, packages):
    if {p.name for p in packages} != set(TREES):
        raise ValueError("expected the sympy and mpmath package subdirectories")
    for package in packages:
        verify_tree(package)

    tasks, qwen, llama, _ = complete(cache, "replay")
    (task,) = [t for t in tasks if t["metadata"]["problem_id"] == 348]
    (observed,) = [
        r for r in read("public-observations.json")["rows"] if r["id"] == 348
    ]
    if observed["category"] != "pass":
        raise ValueError("expected the Qwen-led caller to select its original")
    rid, original = record(qwen, "348")
    lid, other = llama[348]
    item = batch_item(task)
    codes = {
        "reference": item.pop("reference"),
        "local": delivered(original),
        "llama": delivered(other),
    }
    digests = {}
    for tag, path in MODELS.items():
        row = json.loads(pinned(cache, path, False).splitlines()[348])
        if row["id"] != 348 or row["metadata"] != task["metadata"]:
            raise ValueError("archive task mismatch")
        codes[tag] = row["code"]
        digests[tag] = hashlib.sha256(row["code"][0].encode()).hexdigest()
    data = {
        "panel": "matched-draws",
        "postprocessor": postprocessor(cache),
        "tasks": [
            {
                **item,
                "origin": task["metadata"]["perturbation_origin_id"],
                "codes": codes,
            }
        ],
    }
    (base,) = grade(cache, {**data, "panel": "archived-submissions"})["rows"]
    unresolved = {
        key
        for key, score in base["scores"].items()
        if score.get("status") == "missing_module"
    }
    if unresolved != {"4o", "llama"}:
        raise ValueError("unexpected set of missing dependencies for task 348")
    (row,) = grade(cache, data, extra_packages=packages)["rows"]
    return {
        "packages": TREES,
        "request": rid,
        "llamaRequest": lid,
        "archiveAnswers": digests,
        "localAnswers": {
            model: hashlib.sha256(draw["answer"].encode()).hexdigest()
            for model, draw in (("qwen", original), ("llama", other))
        },
        "baseRuntime": base,
        "row": row,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("packages", nargs=2, type=Path)
    args = p.parse_args()
    print(json.dumps(supplement(args.cache, args.packages), sort_keys=True, indent=2))
