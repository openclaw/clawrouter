"""Fetch optional pinned HELM objects and project individual labeled choices."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from votes import HERE, LETTERS, MODELS, SUBJECTS, digest, identity, read_lines, require

FILES = ("instances.json", "scenario_state.json", "display_predictions.json", "per_instance_stats.json")


def sources():
    rows = read_lines(HERE / "sources.jsonl")
    keys = {(r["task"], r["model"], r["file"]) for r in rows}
    require(len(rows) == len(keys) and keys == {(t, m, f) for t in SUBJECTS for m in MODELS for f in FILES}, "source manifest incomplete")
    return rows


def path_for(directory, r):
    return directory / (r["model"] + "-" + r["task"] + "-" + r["file"])


def download(directory, records=None):
    directory.mkdir(exist_ok=True, parents=True)
    if records is None:
        records = sources()
    for r in records:
        path = path_for(directory, r)
        if path.exists():
            require(digest(path.read_bytes()) == r["sha256"], "existing source differs: " + path.name)
            continue
        url = "https://storage.googleapis.com/storage/v1/b/crfm-helm-public/o/" + quote(r["name"], safe="")
        url += "?" + urlencode({"alt": "media", "generation": r["generation"]})
        with urlopen(Request(url, headers={"Accept-Encoding": "gzip"}), timeout=45) as response:
            packed = response.read(r["size"] + 1)
        require(len(packed) == r["size"] and base64.b64encode(hashlib.md5(packed).digest()).decode() == r["md5"], "object differs")
        raw = gzip.decompress(packed) if packed.startswith(b"\x1f\x8b") else packed
        require(digest(raw) == r["sha256"], "decoded source differs")
        with path.open("xb") as f:
            f.write(raw)


def by_id(items, key):
    indexed = {r[key]: r for r in items}
    require(len(items) == len(indexed), "duplicate source id")
    return indexed


def project_run(subject, files, *, distinguish_instances=False):
    instances = by_id(files["instances.json"], "id")
    display = by_id(files["display_predictions.json"], "instance_id")
    stats = by_id(files["per_instance_stats.json"], "instance_id")
    states = files["scenario_state.json"]["request_states"]
    aligned = {}
    seen_ids = set()
    for state in states:
        i = state["instance"]["id"]
        require(i not in seen_ids, "duplicate native request")
        seen_ids.add(i)
        instance = instances[i]
        pred, official = display[i], stats[i]
        require(instance == state["instance"] and instance["split"] == "test" and
                state["train_trial_index"] == pred["train_trial_index"] == official["train_trial_index"] == 0,
                "source trial differs")
        refs = instance["references"]
        options = [r["output"]["text"] for r in refs]
        require(len(options) == 4 and state["output_mapping"] == dict(zip(LETTERS, options)), "option order differs")
        correct = [j for j, r in enumerate(refs) if "correct" in r["tags"]]
        require(bool(correct), "missing reference")
        gold = tuple(LETTERS[j] for j in correct)
        outputs = state["result"]["completions"]
        require(state["result"]["success"] and len(outputs) == 1 and outputs[0]["text"] == pred["predicted_text"], "unexpected completion")
        letter = outputs[0]["text"].strip()
        answer = letter if letter in tuple(LETTERS) else None
        require(state["output_mapping"].get(letter) == pred.get("mapped_output"), "display choice differs")
        scores = [v["mean"] for v in official["stats"] if v["name"]["name"] == "exact_match"]
        require(scores == [int(answer in gold)] and scores[0] == pred["stats"]["exact_match"], "official result differs")
        require(not any(token.get("top_logprobs") for token in outputs[0].get("tokens", [])),
                "alternative token scores now present; review the probability-substudy contract")
        ident = identity(subject, instance["input"]["text"], options)
        if distinguish_instances:
            ident = (i, ident)
        require(ident not in aligned, "duplicate question and option sequence")
        aligned[ident] = (gold, answer)
    require(seen_ids == instances.keys() == display.keys() == stats.keys(), "run denominator differs")
    return aligned


def project(directory):
    all_files = {}
    for r in sources():
        data = path_for(directory, r).read_bytes()
        require(digest(data) == r["sha256"], "source checksum mismatch")
        all_files.setdefault((r["task"], r["model"]), {})[r["file"]] = json.loads(data)
    rows = []
    for subject in SUBJECTS:
        runs = {m: project_run(subject, all_files[subject, m]) for m in MODELS}
        ids = runs[MODELS[0]].keys()
        require(all(r.keys() == ids for r in runs.values()), "models evaluated different questions")
        for ident in sorted(ids):
            golds = {run[ident][0] for run in runs.values()}
            require(len(golds) == 1, "inconsistent official gold")
            rows.append({"subject": subject, "id": ident, "gold": list(golds.pop()), "answers": {m: runs[m][ident][1] for m in MODELS}})
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    download(args.directory)
    require(project(args.directory) == read_lines(HERE / "choices.jsonl"), "archived panel differs")
    print("Verified every source object, native prediction and official exact-match score.")
