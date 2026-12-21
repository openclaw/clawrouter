"""Compare an explicit natural-language handoff with a matched same-family repeat."""

import argparse
import csv
import hashlib
import json
import re
import tarfile
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

MODELS = ("gpt-5", "claude-sonnet-4")
TOPICS = {"Art", "Sports", "Geography", "Music", "TV shows", "Video games"}
PINS = {
    "simpleqa-verified-0dc97e0d.csv": "b5db21155444763543fe31b67e7cf28ce2bb225742a5b889421c5f182e2f92f5",
    "bench-release.tar.gz": "b79f8cde1a6f029c2efa663a3a3b6f7748defb22341fe59f328cebef6648c8f1",
}
UNSURE = re.compile(
    r"^(?:(?:sorry|i(?:'m| am) sorry)[,.!\s]+)?"
    r"(?:i (?:do not|don't) know\b|i(?:'m| am) (?:not (?:sure|certain|able to)|unable to)\b|"
    r"i (?:cannot|can't|could not|couldn't) (?:determine|confirm|find|verify|identify|answer|say)\b|"
    r"i (?:do not|don't) have (?:enough|sufficient|reliable|access)\b|"
    r"(?:unknown|not enough information)[.!]?$)",
    re.IGNORECASE,
)


def normalize(s):
    return " ".join(unicodedata.normalize("NFKC", s).casefold().split())


def asks_for_help(text):
    return bool(UNSURE.match(normalize(text).replace("’", "'")))


def usable(row):
    return (
        isinstance(row["raw_output"], str)
        and bool(row["raw_output"].strip())
        and not row["raw_output"].lstrip().startswith("Generation failed:")
    )


def panel(cache, *, topics=TOPICS, models=MODELS):
    for name, checksum in PINS.items():
        with (cache / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != checksum:
                raise ValueError(f"source checksum mismatch: {name}")
    official = defaultdict(list)
    with (cache / "simpleqa-verified-0dc97e0d.csv").open(
        newline="", encoding="utf-8-sig"
    ) as f:
        for row in csv.DictReader(f):
            official[normalize(row["problem"])].append(row)
    keys = {
        k: v[0] for k, v in official.items() if len(v) == 1 and v[0]["topic"] in topics
    }
    rows, subset_ids = archive_rows(cache, keys, models)
    return keys, rows, subset_ids


def archive_rows(cache, keys, models):
    rows = defaultdict(lambda: defaultdict(list))
    subset_ids = set()
    with tarfile.open(cache / "bench-release.tar.gz", "r|gz", bufsize=1 << 20) as tar:
        for entry in tar:
            parts = entry.name.split("/")
            if (
                len(parts) != 5
                or parts[:2] != ["bench-release", "simpleqa"]
                or not entry.isfile()
            ):
                continue
            _, _, split, model, filename = parts
            if (
                split not in ("test", "subset_500")
                or model not in models
                or not filename.endswith(".json")
            ):
                continue
            data = json.load(tar.extractfile(entry))
            if (
                data["model_name"],
                data["split"],
                data["dataset_name"],
                data["demo"],
            ) != (model, split, "simpleqa", False):
                raise ValueError("unexpected SimpleQA run")
            for r in data["records"]:
                key = normalize(r["origin_query"])
                if split == "subset_500":
                    subset_ids.add(key)
                if key in keys:
                    rows[key][split, model].append(r)
    return rows, subset_ids


def aligned(keys, rows, subset_ids, repeat, models=MODELS, *, required_text=None):
    required_text = set(models) if required_text is None else set(required_text)
    out, exclusions = [], Counter()
    arms = [
        (split, m)
        for split in (("subset_500", "test") if repeat else ("test",))
        for m in models
    ]
    for key, official in sorted(keys.items()):
        if (key in subset_ids) != repeat:
            continue
        if any(len(rows[key][arm]) != 1 for arm in arms):
            exclusions["missing_or_ambiguous_member"] += 1
            continue
        by_arm = {arm: rows[key][arm][0] for arm in arms}
        values = list(by_arm.values())
        if any(
            normalize(r["ground_truth"]) != normalize(official["answer"])
            for r in values
        ):
            exclusions["changed_reference"] += 1
            continue
        if len({r["prompt"] for r in values}) != 1 or any(
            r["prompt"] != r["origin_query"] for r in values
        ):
            exclusions["different_native_prompt"] += 1
            continue
        if any(
            not usable(r) for (_, model), r in by_arm.items() if model in required_text
        ):
            exclusions["no_returned_text"] += 1
            continue
        if any(
            r["prediction"] not in ("A", "B", "C")
            or r["score"] != int(r["prediction"] == "A")
            for r in values
            if usable(r)
        ):
            exclusions["unusable_source_grade"] += 1
            continue
        for r in values:
            if any(
                type(r[k]) is not int or r[k] < 0
                for k in ("prompt_tokens", "completion_tokens")
            ):
                raise ValueError("invalid recorded tokens")
            price = Decimal(str(r["cost"]))
            if not price.is_finite() or price < 0:
                raise ValueError("invalid source price")
        out.append((official, by_arm))
    return out, exclusions


def study_rows(rows, early, lead):
    peer = next(m for m in MODELS if m != lead)
    stats = defaultdict(Counter)
    switches = defaultdict(Counter)
    prices = defaultdict(Decimal)
    random = defaultdict(Counter)
    comparison = Counter()
    for official, arms in rows:
        a = arms[early, lead]
        b = arms["test", peer]
        flagged = asks_for_help(a["raw_output"])
        after = b if flagged else a
        policies = {
            "lead": [a],
            "peer": [b],
            "on_abstention": [a, b] if flagged else [a],
        }
        group = random[official["topic"]]
        group["size"] += 1
        group["flagged"] += flagged
        group["delta"] += (b["prediction"] == "A") - (a["prediction"] == "A")
        if early == "subset_500":
            repeated = arms["test", lead]
            comparison["repeat_text_identical"] += (
                a["raw_output"] == repeated["raw_output"]
            )
            if flagged:
                comparison["flagged_repeat_text_identical"] += (
                    a["raw_output"] == repeated["raw_output"]
                )
            policies["private_repeat"] = [a, repeated] if flagged else [a]
            if flagged:
                comparison["cross_family_only_correct"] += (
                    b["prediction"] == "A" and repeated["prediction"] != "A"
                )
                comparison["same_family_only_correct"] += (
                    repeated["prediction"] == "A" and b["prediction"] != "A"
                )
        for name, called in policies.items():
            metric = stats[name]
            final = called[-1]["prediction"]
            metric[{"A": "correct", "B": "incorrect", "C": "unattempted"}[final]] += 1
            metric["correct_minus_wrong"] += (final == "A") - (final == "B")
            metric["calls"] += len(called)
            metric["tokens"] += sum(
                r["prompt_tokens"] + r["completion_tokens"] for r in called
            )
            prices[name] += sum(Decimal(str(r["cost"])) for r in called)
            if flagged and name in ("on_abstention", "private_repeat"):
                switches[name][a["prediction"] + "_to_" + final] += 1
        if flagged and a["prediction"] != "A" and after["prediction"] == "A":
            term = re.escape(normalize(official["answer"]))
            comparison["rescues_with_literal_verified_answer"] += bool(
                re.search(r"(?<!\w)" + term + r"(?!\w)", normalize(b["raw_output"]))
            )
    return {
        "cases": len(rows),
        "flagged": sum(r["flagged"] for r in random.values()),
        "random_expected_correct": round(
            stats["lead"]["correct"]
            + sum(r["flagged"] * r["delta"] / r["size"] for r in random.values()),
            3,
        ),
        "routes": {
            name: {**r, "recorded_usd": str(prices[name])} for name, r in stats.items()
        },
        "flagged_transitions": switches,
        "audit": comparison,
    }


def study(cache):
    keys, rows, subset = panel(cache)
    out = {"unique_verified_questions_in_topics": len(keys)}
    for repeat in (False, True):
        matched, excluded = aligned(keys, rows, subset, repeat)
        split = "subset_500" if repeat else "test"
        if not matched:
            raise ValueError("empty comparison")
        out["repeat" if repeat else "primary"] = {
            "matched": len(matched),
            "exclusions": excluded,
            "topics": Counter(r["topic"] for r, _ in matched),
            "directions": {m: study_rows(matched, split, m) for m in MODELS},
        }
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
