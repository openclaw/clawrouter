"""Replay the prespecified large-model votes without network or model calls."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
SUBJECTS = ("high_school_geography", "marketing", "sociology", "world_religions")
MODELS = ("llama", "mistral", "qwen", "gpt", "claude")
POOLS = {"dense": MODELS[:3], "frontier": ("llama", "gpt", "claude"), "five": MODELS}
LETTERS = "ABCD"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def choose(answers):
    """Plurality of valid letters; earliest tied member in fixed order wins."""
    counts = Counter(v for v in answers if v is not None)
    if not counts:
        return None
    largest = max(counts.values())
    return next(v for v in answers if v is not None and counts[v] == largest)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def identity(subject, question, alternatives):
    return digest(json.dumps([subject, question, alternatives], separators=(",", ":"), ensure_ascii=False).encode())


def read_lines(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def summarize(rows):
    decisions = []
    for r in rows:
        require(r["subject"] in SUBJECTS and isinstance(r["gold"], list) and bool(r["gold"]) and all(x in tuple(LETTERS) for x in r["gold"]), "invalid subject or reference")
        answers = r["answers"]
        require(set(answers) == set(MODELS) and all(v in (None, *LETTERS) for v in answers.values()), "invalid model choice")
        decisions.append({name: choose([answers[m] for m in members]) for name, members in POOLS.items()})

    report = {}
    for panel in (*SUBJECTS, "all"):
        cohort = [(r, d) for r, d in zip(rows, decisions) if panel == "all" or r["subject"] == panel]
        require(bool(cohort), "empty subject")
        result = {"questions": len(cohort)}
        result["direct"] = {m: sum(r["answers"][m] in r["gold"] for r, _ in cohort) for m in MODELS}
        result["abstentions"] = {m: sum(r["answers"][m] is None for r, _ in cohort) for m in MODELS}
        for name, members in POOLS.items():
            # The strongest observed individual is a comparator only; choose()
            # cannot access its identity, outcomes or any reference answer.
            best = max(members, key=result["direct"].get)
            correct = sum(d[name] in r["gold"] for r, d in cohort)
            oracle = sum(any(r["answers"][m] in r["gold"] for m in members) for r, _ in cohort)
            wins = sum(d[name] in r["gold"] and r["answers"][best] not in r["gold"] for r, d in cohort)
            harms = sum(d[name] not in r["gold"] and r["answers"][best] in r["gold"] for r, d in cohort)
            require(correct - result["direct"][best] == wins - harms, "paired score identity failed")
            result[name] = {"correct": correct, "oracle": oracle, "best": best, "rescues": wins, "harms": harms}
        report[panel] = result
    report["macro_accuracy"] = {
        arm: sum((report[t]["direct"][arm] if arm in MODELS else report[t][arm]["correct"]) / report[t]["questions"]
                 for t in SUBJECTS) / len(SUBJECTS)
        for arm in (*MODELS, *POOLS)
    }
    return report


def evaluate(rows):
    primary = [r for r in rows if len(r["gold"]) == 1]
    return {"unique_reference": summarize(primary), "all_official": summarize(rows),
            "multi_reference_items": len(rows) - len(primary)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-source-dir", type=Path, help="verify checksums and regenerate choices from the Stanford exports")
    args = parser.parse_args()
    rows = read_lines(HERE / "choices.jsonl")
    require(len(rows) == len({r["id"] for r in rows}) == 804, "incomplete or duplicate panel")
    if args.verify_source_dir:
        from verify import project
        require(project(args.verify_source_dir) == rows, "stored choices differ from source projection")
    print(json.dumps(evaluate(rows), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
