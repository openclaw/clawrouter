"""Rebuild a text-free language-choice fixture from the authors' archived submissions."""
import argparse
import csv
import hashlib
import io
import json
import re
import zipfile
import subprocess
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAIRS = (("gpt-4-turbo", "command-r-plus"), ("mistral-large", "llama-3-instruct"))
SCRIPTS = {"ar": "Arab", "hi": "Deva", "ja": "Jpan", "ko": "Hang", "ru": "Cyrl", "zh": "Hans"}


LANGUAGES = {"ar": "Arabic", "hi": "Hindi", "ja": "Japanese", "ko": "Korean", "ru": "Russian", "zh": "Chinese"}


def verified_file(root, name):
    spec = json.loads((HERE / "sources.json").read_bytes())["files"][name]
    data = (root / Path(name).name).read_bytes()
    if len(data) != spec["size"] or hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() != spec["blob"]:
        raise ValueError(f"wrong release file {name}")
    return data


def check_prompt_families(root, cases):
    observed = {(r["source"], r["lang"], r["id"]) for r in cases if r["task"] == "crosslingual"}
    expected = {}
    with zipfile.ZipFile(io.BytesIO(verified_file(root, "test_sets.zip"))) as archive:
        for source in sorted({source for source, _, _ in observed}):
            families = {}
            for lang, name in LANGUAGES.items():
                start = None
                original_words = []
                path = f"test_sets/crosslingual/{source}/{lang}.csv"
                with archive.open(path) as file:
                    reader = csv.DictReader(io.TextIOWrapper(file, encoding="utf-8", newline=""))
                    for i, row in enumerate(reader):
                        normalized = re.sub(r"\b" + name + r"\b", "TARGET", row["prompt"], flags=re.I)
                        if families.setdefault(i, normalized) != normalized:
                            raise ValueError("ordinal refers to different crosslingual prompts")
                        words = re.findall(r"\w+", normalized.casefold())
                        if row["location"] == "Start":
                            # Some "Start" variants put the instruction inside the first sentence.
                            _, marker, tail = normalized.partition("TARGET")
                            if not marker:
                                raise ValueError("missing target-language instruction")
                            original_words = re.findall(r"\w+", tail.casefold())
                            start = str(i)
                        # The release places each base prompt before its middle/end variants.
                        # Check the shared request suffix in order, allowing inserted instructions.
                        stream = iter(words)
                        if start is None or not original_words or not all(w in stream for w in original_words):
                            raise ValueError("prompt variant does not preserve its base request")
                        expected[source, lang, str(i)] = start
    if expected.keys() != observed:
        raise ValueError("crosslingual responses do not cover the source prompt inventory")
    for row in cases:
        if row["task"] == "crosslingual":
            row["family"] = expected[row["source"], row["lang"], row["id"]]


def read_output(root, model):
    data = verified_file(root, f"outputs/{model}.csv")
    table = {}
    for row in csv.DictReader(io.StringIO(data.decode(), newline="")):
        key = tuple(row[k] for k in ("task", "source", "language", "id"))
        if row["model"] != model or key in table or not all(key):
            raise ValueError("missing or duplicate item identity")
        table[key] = row["completion"]
    return table


def run_lines(command, values):
    payload = "".join(json.dumps(value, ensure_ascii=False) + "\n" for value in values)
    lines = subprocess.check_output(command, input=payload.encode()).decode().splitlines()
    if len(lines) != len(values):
        raise ValueError("incomplete subprocess response")
    return [json.loads(line) for line in lines]


def verdict(record, target):
    def match(prediction):
        return prediction == target or (target == "zh" and prediction in ("zh-Hans", "zh-Hant"))
    lines = record["lines"]
    return [match(record.get("document")), all(match(v) for v in lines) if lines else None]


def pair_cases(root, models):
    first, peer = (read_output(root, m) for m in models)
    keys, values, requests = [], [], []
    coverage = Counter()
    for key in sorted(first.keys() | peer.keys()):
        a, b = first.get(key), peer.get(key)
        coverage["union"] += 1
        coverage["missing_first"] += a is None
        coverage["missing_peer"] += b is None
        if not a or not a.strip() or not b or not b.strip():
            continue
        values.append((a, b))
        keys.append(key)
        script = SCRIPTS.get(key[2], "Latn")
        requests.extend([{"script": script, "first": a, "peer": b}, {"script": script, "first": b, "peer": a}])
    coverage["paired_nonblank"] = len(keys)
    choices = run_lines(["node", str(HERE / "check.mjs")], requests)
    # Routing decisions are sealed before independent language recognition.
    cases = []
    for i, (key, texts) in enumerate(zip(keys, values, strict=True)):
        task, source, lang, item = key
        outcomes = choices[2*i:2*i+2]
        if lang not in SCRIPTS:
            if any(v["strict"] != "unsupported" or v["loose"] != "unsupported" for v in outcomes):
                raise ValueError("unsupported writing system routed")
            coverage["unsupported"] += 1
            continue
        cases.append({"task": task, "source": source, "lang": lang, "id": item,
                      "strict": [v["strict"] for v in outcomes], "loose": [v["loose"] for v in outcomes],
                      "peer_ok": [[v["strictPeer"], v["loosePeer"]] for v in outcomes], "texts": texts})
    coverage["supported"] = len(cases)
    return cases, dict(coverage)


def project(root, recognizer):
    cases, coverage = [], {}
    for i, models in enumerate(PAIRS):
        group, coverage[str(i)] = pair_cases(root, models)
        check_prompt_families(root, group)
        for case in group:
            case["pair"] = i
        cases.extend(group)
    unique = sorted({text for case in cases for text in case["texts"]})
    observed = dict(zip(unique, run_lines([str(recognizer)], unique), strict=True))
    for case in cases:
        case["grades"] = [verdict(observed[text], case["lang"]) for text in case.pop("texts")]
    return cases, coverage


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outputs", type=Path)
    parser.add_argument("recognizer", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    rows, counts = project(args.outputs, args.recognizer.resolve())
    (args.destination / "cases.jsonl").write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows))
    (args.destination / "coverage.json").write_text(json.dumps(counts, indent=2, sort_keys=True) + "\n")
