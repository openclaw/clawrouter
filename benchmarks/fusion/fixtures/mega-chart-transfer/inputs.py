"""Join the three chart releases on source questions, media, targets and IDs."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys

from mega_release import FILES, TASKS, chart_tasks

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "charxiv-frontier-consensus"))
from field_routing import reader_input
from replay import MODELS


def images_key(path):
    return hashlib.sha256(path.encode()).hexdigest()


def aligned_queries(tasks, names, *, allow_global_images=False):
    seen_ids = set()
    for name in names:
        samples = {m: entries[name] for m, entries in tasks.items()}
        first = next(iter(samples))
        source = samples[first]
        common = ("global_description", "global_images", "example_info")
        if any(s["eval_type"] != "rule" or any(s[k] != source[k] for k in common) for s in samples.values()):
            raise ValueError(f"task context differs for {name}")
        by_model = {}
        for model, task in samples.items():
            records = task["query_response"]
            index = {r["query_idx"]: r for r in records}
            if len(index) != len(records) or set(index) != set(range(len(source["query_response"]))):
                raise ValueError(f"missing or repeated query for {name}/{model}")
            by_model[model] = index
        for idx in sorted(by_model[first]):
            row = by_model[first][idx]
            paths = row["images"]
            global_paths = source["global_images"] if allow_global_images else []
            if (not isinstance(paths, list) or not isinstance(global_paths, list)
                    or not (paths or global_paths)
                    or any(not isinstance(p, str) or not p for p in [*paths, *global_paths])):
                raise ValueError(f"invalid image references for {name}/{idx}")
            if not isinstance(row["global_idx"], str) or not row["global_idx"] or row["global_idx"] in seen_ids:
                raise ValueError(f"invalid or duplicate query identity for {name}/{idx}")
            seen_ids.add(row["global_idx"])
            aligned = {}
            for model, index in by_model.items():
                other = index[idx]
                if any(other[k] != row[k] for k in ("global_idx", "images", "correct_answer", "query_text")):
                    raise ValueError(f"misaligned chart query {name}/{idx}/{model}")
                value = other["scores"]["query"]
                if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
                    raise ValueError(f"invalid native query score {name}/{idx}/{model}")
                aligned[model] = other
            yield name, idx, row, aligned


def joined(tasks):
    observations = []
    for name, idx, row, aligned in aligned_queries({m: tasks[m] for m in FILES}, TASKS):
        domain, intent = TASKS[name]
        scores = {MODELS[model]: other["scores"]["query"] for model, other in aligned.items()}
        field = None
        if (name, idx) == ("figureqa", 9):
            if row["query_text"] != "<image>\nQuestion: Does Slate intersect Medium Mint?":
                raise ValueError("annotated crossing question changed")
            field = "11"
        observations.append(dict(task=name, domain=domain, intent=intent, field=field, index=idx,
                                 images=[images_key(path) for path in row["images"]], scores=scores))
    return observations


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mega_cache", type=Path)
    parser.add_argument("charxiv_cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="fetch missing pinned source files")
    args = parser.parse_args()
    records = joined({m: chart_tasks(args.mega_cache, m, args.fetch) for m in FILES})
    src = reader_input(args.charxiv_cache, args.fetch)
    print(json.dumps({"models": src["models"], "calibration": src["rows"], "target": records}))
