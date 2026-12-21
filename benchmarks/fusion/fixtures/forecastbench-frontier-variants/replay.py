"""Replay nine published forecasting systems on resolved retail and flight questions."""
import argparse
from collections import Counter
from datetime import date, timedelta
import hashlib
from itertools import permutations
import json
import math
from pathlib import Path
from statistics import mean, median
import tarfile
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

DAY = "2026-10-25"
HELD_DAY = "2026-11-22"
REV = "60083a99368ec6ef2217904a40fce58eed38c081"
GEN = "1797757108486374"
BASE = f"https://raw.githubusercontent.com/forecastingresearch/forecastbench-datasets/{REV}"
ARCHIVE = "processed_forecast_sets.tar.gz"
CAL_REV = "b5e875dbad31cd81b7ec53ceb70e5eb0a465e558"
CAL_FILE = f"pre-holdout/{CAL_REV}/{DAY}_resolution_set.json"

def source_names(day):
    return f"datasets/question_sets/{day}-llm.json", f"datasets/resolution_sets/{day}_resolution_set.json"


QUESTIONS, RESOLUTIONS = source_names(DAY)
HELD_QUESTIONS, HELD_RESOLUTIONS = source_names(HELD_DAY)
FILES = {
    CAL_FILE: (f"https://raw.githubusercontent.com/forecastingresearch/forecastbench-datasets/{CAL_REV}/{RESOLUTIONS}",
               116886, "eacdf2df661e0ace61b0a2be993a660ab1247de433c7837303316d12aff59078"),
    ARCHIVE: (f"https://storage.googleapis.com/www.forecastbench.org/assets/data/processed-forecast-sets/{ARCHIVE}?generation={GEN}",
              94956962, "c747636e9fc16bc140582ad65717e6aef98a212b64c3cb8da0858e1c17d608ec"),
    QUESTIONS: (f"{BASE}/{QUESTIONS}", 1473008, "3a362bac485d182657183acf36526e6fc9823e4f49627078823b27e8ac33bb39"),
    HELD_QUESTIONS: (f"{BASE}/{HELD_QUESTIONS}", 1516372, "4bb4cc57450dfe27032ee85fb75ee24d7bb4906fc6f762c5a4de2c45cbb7c952"),
    HELD_RESOLUTIONS: (f"{BASE}/{HELD_RESOLUTIONS}", 123105, "87e4f885a8156f027bc43c324fdb2b06f064f4bf8fabf5efd72fc0d87e6814fa"),
    RESOLUTIONS: (f"{BASE}/{RESOLUTIONS}", 183498, "9463ac2b39d386320afbe8d3e2accd436563038d119351038390ccbccf2b609e"),
}
MODELS = {
    "gpt": ("OpenAI.OpenAI", "gpt-6.1-sol"),
    "claude": ("Anthropic.Anthropic", "claude-opus-5-5"),
    "gemini": ("Google.Google DeepMind", "gemini-4-argon"),
}
VARIANTS = (1, 2, 3)
EFFORT = {
    "gpt": {"high": 1, "low": 2, "medium": 3},
    "claude": {"high": 1, "low": 2, "medium": 3},
    "gemini": {"low": 1, "medium": 2, "high": 3},
}
HIGH = {m: config["high"] for m, config in EFFORT.items()}


def pinned(cache, name, fetch, files=FILES):
    url, size, digest = files[name]
    path = cache / name

    def verify(candidate):
        with candidate.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if candidate.stat().st_size != size or actual != digest:
            raise ValueError(f"unexpected pinned bytes for {name}")

    if fetch and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=path.parent, delete=False) as out:
            tmp = Path(out.name)
        try:
            with urlopen(url, timeout=60) as source, tmp.open("wb") as out:
                while block := source.read(1024 * 1024):
                    out.write(block)
                    if out.tell() > size:
                        raise ValueError(f"oversized response for {name}")
            verify(tmp)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    else:
        verify(path)
    return path


def roster(day, variants=None):
    if variants is None:
        variants = {m: VARIANTS if day == DAY else (HIGH[m],) for m in MODELS}
    files = {}
    for label, (provider, model) in MODELS.items():
        for variant in variants.get(label, ()):
            filename = f"{day}.ForecastBench.{provider}.{model}-run-variant-{variant:02d}-zero-shot-with-freeze-values.json"
            files[f"forecastbench-processed-forecast-sets/{day}/{filename}"] = (label, variant)
    return files


def iso_day(value):
    return date.fromisoformat(value.removesuffix("T00:00:00.000")).isoformat()


def cohort(questions, day, horizons, *, source="serpapi"):
    selected = {}
    for row in questions:
        if row["source"] != source:
            continue
        title = row["question"]
        if source in ("fred", "yfinance"):
            stratum = source
        elif title.startswith("Will the listed price in USD"):
            stratum = "retail"
        elif title.startswith("Will the departure delay in minutes"):
            stratum = "flights"
        else:
            continue
        for days in horizons:
            horizon = (date.fromisoformat(day) + timedelta(days=days)).isoformat()
            key = (row["id"], horizon)
            if source in ("fred", "yfinance") and horizon not in row["resolution_dates"]:
                continue
            if horizon not in row["resolution_dates"] or key in selected:
                raise ValueError("missing horizon or duplicate source item")
            selected[key] = stratum
    return selected


def unique_rows(rows, selected, *, source="serpapi"):
    by_item = {}
    for row in rows:
        if row["source"] != source:
            continue
        key = (row["id"], iso_day(row["resolution_date"]))
        if key not in selected:
            continue
        if row["direction"] not in (None, []) or key in by_item:
            raise ValueError("ambiguous direction or duplicate item at a horizon")
        by_item[key] = row
    return by_item


def archive_releases(path, wanted):
    seen = set()
    with tarfile.open(path, "r|gz") as archive:
        for member in archive:
            if member.name not in wanted:
                continue
            key = wanted[member.name]
            if not member.isfile() or key in seen:
                raise ValueError("invalid or duplicate system archive member")
            seen.add(key)
            yield key, json.load(archive.extractfile(member))
    if seen != set(wanted.values()):
        raise ValueError("missing system variant")


def read_systems(path, selected, day, variants=None, *, source="serpapi"):
    systems, labels = {}, {}
    for key, release in archive_releases(path, roster(day, variants)):
        model = MODELS[key[0]][1]
        if (release["organization"] != "ForecastBench" or not release["model"].startswith(model + "-")
                or release["forecast_due_date"] != day or release["question_set"] != f"{day}-llm.json"
                or release["leaderboard_eligible"] is not True):
            raise ValueError("misaligned system or forecast origin")
        effort = next(name for name, number in EFFORT[key[0]].items() if number == key[1])
        if f"-{effort}-web-search-" not in release["model"]:
            raise ValueError("unexpected web-search effort configuration")
        systems[key] = unique_rows(release["forecasts"], selected, source=source)
        labels[f"{key[0]}-{key[1]}"] = release["model"]
    return systems, labels


def aligned(selected, resolutions, systems, day, *, historical_snapshot=False):
    cases, dropped = [], Counter()
    for key, stratum in selected.items():
        truth = resolutions.get(key)
        if truth is None or truth["resolved"] is not True:
            dropped[(key[1], "unresolved")] += 1
            continue
        y = truth["resolved_to"]
        if type(y) not in (int, float) or y not in (0, 1):
            raise ValueError("nonbinary resolution")
        forecasts = {}
        for arm, records in systems.items():
            row = records.get(key)
            if row is None or row["imputed"] is True:
                continue
            if (iso_day(row["forecast_due_date"]) != day or row["imputed"] is not False
                    or (not historical_snapshot and (row["resolved"] is not True or row["resolved_to"] != y))):
                raise ValueError("model origin or outcome differs from official resolution")
            value = row["forecast"]
            if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
                raise ValueError("invalid probability")
            forecasts[arm] = value
        if set(forecasts) != set(systems):
            dropped[(key[1], "missingOrImputed")] += 1
        else:
            cases.append((key, stratum, y, forecasts))
    return cases, dropped


def estimates(p):
    predictions = {"constantHalf": 0.5, "alwaysNo": 0, "alwaysYes": 1}
    for model in MODELS:
        for v in VARIANTS:
            predictions[f"{model}-{v}"] = p[model, v]
        predictions[f"{model}-three"] = mean(p[model, v] for v in VARIANTS)
    for v in VARIANTS:
        triplet = [p[m, v] for m in MODELS]
        predictions[f"mixed-{v}"] = mean(triplet)
        predictions[f"median-{v}"] = median(triplet)
    for effort in ("low", "medium", "high"):
        predictions[f"mixed-{effort}"] = mean(p[m, EFFORT[m][effort]] for m in MODELS)
    for levels in permutations(("low", "medium", "high")):
        label = "-".join(levels)
        predictions[f"balanced-{label}"] = mean(p[m, EFFORT[m][level]] for m, level in zip(MODELS, levels))
    for a, b, c in permutations(VARIANTS):
        predictions[f"mixed-{a}{b}{c}"] = mean([p["gpt", a], p["claude", b], p["gemini", c]])
    return predictions


def summarize(cases):
    if not cases:
        return {"items": 0}
    squared = [{m: (v - y) ** 2 for m, v in estimates(p).items()} for _, _, y, p in cases]
    loss = {arm: mean(row[arm] for row in squared) for arm in squared[0]}
    best = min((f"{m}-{v}" for m in MODELS for v in VARIANTS), key=loss.get)
    best_same = min((f"{m}-three" for m in MODELS), key=loss.get)
    return {"items": len(cases), "yes": sum(y for _, _, y, _ in cases), "brier": loss,
            "bestSingleton": best, "bestSameFamilyPanel": best_same,
            "mixedWinsAgainstBestPanel": sum(row["mixed-1"] < row[best_same] for row in squared),
            "mixedLossesAgainstBestPanel": sum(row["mixed-1"] > row[best_same] for row in squared)}


def load_cohort(cache, archive, day, horizons, fetch, *, variants=None, files=FILES, source="serpapi", snapshot=None):
    qname, rname = source_names(day)
    questions = json.loads(pinned(cache, qname, fetch, files).read_bytes())
    resolutions = json.loads(pinned(cache, snapshot or rname, fetch, files).read_bytes())
    if any(release["forecast_due_date"] != day for release in (questions, resolutions)):
        raise ValueError("source forecast origin mismatch")
    selected = cohort(questions["questions"], day, horizons, source=source)
    systems, labels = read_systems(archive, selected, day, variants, source=source)
    cases, dropped = aligned(selected, unique_rows(resolutions["resolutions"], selected, source=source), systems, day,
                             historical_snapshot=snapshot is not None)
    return selected, cases, dropped, labels


def as_of_training(cases, release, day=DAY):
    if release["forecast_due_date"] != day:
        raise ValueError("unexpected calibration origin")
    horizon = (date.fromisoformat(day) + timedelta(days=7)).isoformat()
    rows = [r for r in cases if r[0][1] == horizon]
    original = unique_rows(release["resolutions"], {r[0] for r in rows})
    for key, _, y, _ in rows:
        outcome = original.get(key)
        if not outcome or outcome["resolved"] is not True or outcome["resolved_to"] != y:
            raise ValueError("calibration label missing or revised since pre-holdout snapshot")
    return rows


def best_reader(training):
    if not training:
        raise ValueError("missing calibration cases")
    return min(MODELS, key=lambda m: mean((p[m, HIGH[m]] - y) ** 2 for _, _, y, p in training))


def chronological(training, held):
    fallback = best_reader(training)
    choices = {s: best_reader([r for r in training if r[1] == s]) for s in sorted({r[1] for r in training})}
    known = {r[0][0] for r in training}
    scores, groups, calls = [], [], Counter()
    for (item, _), stratum, y, p in held:
        fixed = {m: p[m, v] for m, v in HIGH.items()}
        reader = choices.get(stratum, fallback)
        calls[reader] += 1
        predictions = {**fixed, "mean": mean(fixed.values()), "global": fixed[fallback], "routed": fixed[reader],
                       "constantHalf": 0.5, "alwaysNo": 0.0}
        scores.append({name: (value - y) ** 2 for name, value in predictions.items()})
        groups.append({stratum, "all", "seen" if item in known else "unseen"})
    report = {}
    for group in ("all", "retail", "flights", "seen", "unseen"):
        subset = [r for r, tags in zip(scores, groups) if group in tags]
        report[group] = {"cases": len(subset), "brier": {
            arm: mean(r[arm] for r in subset) for arm in (subset[0] if subset else {})}}
    return {"trainingItems": len(training), "global": fallback, "modelByStratum": choices,
            "routedCalls": dict(calls), "groups": report}


def replay(cache, fetch=False):
    archive = pinned(cache, ARCHIVE, fetch)
    selected, cases, dropped, labels = load_cohort(cache, archive, DAY, [7, 30], fetch)
    horizons = {}
    for horizon in sorted({key[1] for key in selected}):
        rows = [case for case in cases if case[0][1] == horizon]
        horizons[horizon] = {"eligible": sum(key[1] == horizon for key in selected),
                             "dropped": {why: n for (h, why), n in dropped.items() if h == horizon},
                             "all": summarize(rows),
                             "strata": {s: summarize([r for r in rows if r[1] == s]) for s in ("retail", "flights")}}
    held_selected, held_cases, held_dropped, held_labels = load_cohort(cache, archive, HELD_DAY, [7], fetch)
    if any(labels[arm] != name for arm, name in held_labels.items()):
        raise ValueError("high-effort settings changed between origins")
    training = as_of_training(cases, json.loads(pinned(cache, CAL_FILE, fetch).read_bytes()))
    transfer = chronological(training, held_cases)
    transfer.update(origin=HELD_DAY, eligible=len(held_selected), dropped={why: n for (_, why), n in held_dropped.items()})
    return {"origin": DAY, "systems": labels, "horizons": horizons, "chronological": transfer}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(replay(args.cache, args.fetch), indent=2, sort_keys=True))
