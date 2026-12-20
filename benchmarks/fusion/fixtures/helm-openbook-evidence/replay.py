"""Replay four HELM workers on NaturalQuestions and NarrativeQA using pinned public objects."""

import argparse
import base64
import gzip
import hashlib
import json
import os
import random
import re
import string
import tempfile
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
MODELS = ("deepseek", "llama", "gpt", "claude")
TASKS = {"natural": 1000, "narrative": 470}
FILES = ("scenario_state.json", "display_predictions.json")
TOPIC = re.compile(
    r"\b("
    r"sports?|teams?|players?|football|soccer|baseball|basketball|hockey|golf|tennis|rugby"
    r"|cricket|olympics?|nba|nfl|nhl|mlb|world cup|super bowl|world series|grand slam"
    r"|championship|champions|league|tournament|stadium|singers?|sang|songs?|sings|sung|musical"
    r"|music|band|album|lyrics|guitar|piano|opera|movies?|films?|filmed|filming|played|plays"
    r"|actors?|actress|directed|directors?|cinema|screenplay|voice of|tv|television|episodes?"
    r"|seasons?|shows?|sitcom|series|novels?|books?|authors?|poems?|poetry|poet|wrote|written"
    r"|characters?|geography|mountains?|rivers?|lakes?|cities|city|capital|islands?|oceans?"
    r"|coast|continent|counties|county"
    r")\b",
    re.IGNORECASE,
)
EXCLUDE = re.compile(
    r"\b("
    r"kill\w*|murders?|weapon\w*|explosiv\w*|bomb\w*|gun\w*|warfare|suicid\w*|shooting|abuse"
    r"|rapes?|terror\w*|assass\w*|hostage\w*|tortur\w*|military|battle\w*|hiv|covid\w*|cancer"
    r"|disease\w*|virus\w*|cipher\w*|encrypt\w*|exploit\w*|hack\w*"
    r")\b",
    re.IGNORECASE,
)
PUNCTUATION = str.maketrans("", "", string.punctuation)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def normalize(text):
    words = re.sub(r"\b(a|an|the)\b", " ", text.lower().translate(PUNCTUATION))
    return " ".join(words.split())


def is_span(answer, passage):
    answer = normalize(answer)
    return bool(answer) and f" {answer} " in f" {normalize(passage)} "


def select(answers, passage, *, source):
    incumbent = answers[0]
    if source and is_span(incumbent, passage):
        return incumbent
    candidates = [a for a in answers if not source or is_span(a, passage)]
    counts = Counter(map(normalize, candidates))
    return max(candidates, key=lambda a: counts[normalize(a)], default=incumbent)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_object(row, cache, fetch):
    key = base64.b64decode(row["md5"], validate=True)
    require(len(key) == 16, "invalid source identifier")
    path = cache / ("object-" + row["md5"].replace("/", "_"))
    if path.is_file():
        data = path.read_bytes()
    elif fetch:
        url = "https://storage.googleapis.com/storage/v1/b/crfm-helm-public/o/" + quote(row["object"], safe="")
        url += "?" + urlencode({"alt": "media", "generation": row["generation"]})
        with urlopen(Request(url, headers={"Accept-Encoding": "gzip"}), timeout=45) as response:
            data = response.read(row["bytes"] + 1)
    else:
        raise FileNotFoundError(f"Missing pinned object {row['object']}. Use --fetch to populate this cache.")
    require(len(data) == row["bytes"] and digest(data) == row["packed_sha256"], "stored object differs")
    raw = gzip.decompress(data)
    require(digest(raw) == row["sha256"], "decoded object differs")
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(dir=cache)
        temp = Path(name)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)
    return json.loads(raw)


def project(states, display, task):
    count = TASKS[task]
    predictions = {p["instance_id"]: p for p in display}
    require(len(states) == len(predictions) == len(display) == count, "run denominator or trial count differs")
    result = {}
    seen = set()
    for state in states:
        instance = state["instance"]
        native_id = instance["id"]
        text = instance["input"]["text"]
        require(native_id not in seen and text not in result, "duplicate archived item")
        seen.add(native_id)
        p = predictions[native_id]
        outputs = state["result"]["completions"]
        require(state["train_trial_index"] == p["train_trial_index"] == 0 and state["result"]["success"]
                and not state["prompt_truncated"] and len(outputs) == 1
                and outputs[0]["text"] == p["predicted_text"], "incomplete or inconsistent archive answer")
        refs = tuple(r["output"]["text"] for r in instance["references"] if "correct" in r["tags"])
        require(bool(refs), "missing reference")
        result[text] = (digest(state["request"]["prompt"].encode()), refs, p["predicted_text"], p["stats"]["f1_score"])
    return result


def aligned(runs, task):
    keys = runs[MODELS[0]].keys()
    require(all(run.keys() == keys for run in runs.values()), "questions or passages differ across workers")
    rows = []
    for text in sorted(keys):
        values = [runs[m][text] for m in MODELS]
        require(len({v[:2] for v in values}) == 1, "realized prompts or references differ")
        if task == "natural":
            require(text.startswith("Passage: "), "unexpected NaturalQuestions input")
            passage, question = text.removeprefix("Passage: ").rsplit("\n\nQuestion: ", 1)
            if not TOPIC.search(question):
                continue
        else:
            passage, question = text.rsplit("\nQuestion: ", 1)
        if EXCLUDE.search(text):
            continue
        group = digest(("openbook-evidence-v1/" + passage).encode())
        rows.append(dict(question=question, passage=passage, refs=set(map(normalize, values[0][1])),
                         answers={m: runs[m][text][2] for m in MODELS},
                         f1={m: runs[m][text][3] for m in MODELS}, dev=task == "natural" and int(group, 16) % 5 < 2))
    return rows


def evaluate(rows, rank):
    policies = (*MODELS, "plurality", "source")
    totals = {p: dict(exact=0, rescues=0, harms=0, helm_f1=0) for p in policies}
    oracle = accepted = unanimous_misses = 0
    for row in rows:
        answers = [row["answers"][m] for m in rank]
        baseline = normalize(answers[0]) in row["refs"]
        accepted += is_span(answers[0], row["passage"])
        hit = any(normalize(a) in row["refs"] for a in answers)
        oracle += hit
        unanimous_misses += not hit and len(set(map(normalize, answers))) == 1
        choices = dict(row["answers"], source=select(answers, row["passage"], source=True),
                       plurality=select(answers, row["passage"], source=False))
        for p, answer in choices.items():
            correct = normalize(answer) in row["refs"]
            stats = totals[p]
            stats["exact"] += correct
            stats["rescues"] += correct and not baseline
            stats["harms"] += baseline and not correct
            model = p if p in MODELS else next(m for m in rank if row["answers"][m] == answer)
            stats["helm_f1"] += row["f1"][model]
    for stats in totals.values():
        stats["helm_f1"] = round(stats["helm_f1"] / len(rows), 5)
    return dict(questions=len(rows), policies=totals, unchanged_candidate_ceiling=oracle,
                unanimous_misses=unanimous_misses, source_calls=len(rows) + 3 * (len(rows) - accepted))


def paired_interval(rows, rank, comparator):
    blocks = defaultdict(list)
    for row in rows:
        selected = select([row["answers"][m] for m in rank], row["passage"], source=True)
        delta = int(normalize(selected) in row["refs"]) - int(normalize(row["answers"][comparator]) in row["refs"])
        blocks[row["passage"]].append(delta)
    blocks = [(sum(group), len(group)) for group in blocks.values()]
    generator = random.Random(97012)
    estimates = []
    for _ in range(5000):
        sample = generator.choices(blocks, k=len(blocks))
        estimates.append(100 * sum(delta for delta, _ in sample) / sum(size for _, size in sample))
    estimates.sort()
    return [round(estimates[i], 2) for i in (125, 4875)]


def replay(cache, fetch):
    entries = [json.loads(line) for line in (HERE / "sources.jsonl").read_text().splitlines()]
    manifest = {(r["task"], r["model"], r["file"]): r for r in entries}
    require(len(entries) == len(manifest) and set(manifest) ==
            {(t, m, f) for t in TASKS for m in MODELS for f in FILES}, "source manifest differs")
    datasets = {}
    for task in TASKS:
        runs = {}
        for model in MODELS:
            states, display = (read_object(manifest[task, model, f], cache, fetch) for f in FILES)
            runs[model] = project(states["request_states"], display, task)
        datasets[task] = aligned(runs, task)
    dev = [r for r in datasets["natural"] if r["dev"]]
    test = [r for r in datasets["natural"] if not r["dev"]]
    require({r["question"] for r in dev}.isdisjoint(r["question"] for r in test), "question crosses splits")
    rank = sorted(MODELS, key=lambda m: -sum(normalize(r["answers"][m]) in r["refs"] for r in dev))
    results = {}
    for task, rows in (("natural", test), ("narrative", datasets["narrative"])):
        result = evaluate(rows, rank)
        best = max(MODELS, key=lambda m: result["policies"][m]["exact"])
        result["paired_interval_pp"] = {m: paired_interval(rows, rank, m) for m in dict.fromkeys((rank[0], best))}
        results[task] = result
    return dict(development=len(dev), rank=rank, **results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="download missing pinned objects into cache")
    args = parser.parse_args()
    print(json.dumps(replay(args.cache, args.fetch), indent=2))
