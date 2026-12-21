"""Replay field-level consensus and whole-response selection on held screenshots."""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from archive import FIELDS, PANELS, observations
from consensus import assemble, normalize


def matches(answer, gold):
    return {k for k, v in gold.items() if normalize(answer.get(k)) == normalize(v)}


def score(answer, gold):
    return len(matches(answer, gold)) / len(gold)


def medoid(records, order, fields):
    def support(model):
        return sum(normalize(records[model].get(k)) is not None
                   and normalize(records[model][k]) == normalize(records[other].get(k))
                   for other in order if other != model for k in fields)
    return max(order, key=support)


def split(rows):
    test = [r for r in rows if r["index"] >= 4]
    held_images = {path for r in test for path in r["images"]}
    train = [r for r in rows if r["index"] < 4 and held_images.isdisjoint(r["images"])]
    return train, test


def compare(observed, baseline):
    pairs = list(zip(observed, baseline, strict=True))
    return dict(wins=sum(x > y for x, y in pairs), ties=sum(x == y for x, y in pairs),
                losses=sum(x < y for x, y in pairs), delta=mean(x - y for x, y in pairs))


def evaluate(panel, train, held):
    calibration = {m: mean(score(r["records"][m], r["gold"]) for r in train) for m in panel}
    order = sorted(panel, key=calibration.get, reverse=True)
    grades, by_task = defaultdict(list), defaultdict(list)
    populated_hits, exact, empty = Counter(), Counter(), Counter()
    total_populated = total_fields = mixed_sources = novel_records = 0
    for i, row in enumerate(held):
        task, records, gold = row["task"], row["records"], row["gold"]
        fields = FIELDS[task]
        fused = assemble(fields, [records[m] for m in order])
        answers = {m: records[m] for m in panel}
        answers.update(blank=dict.fromkeys(fields, ""), field=fused["record"],
                       medoid=records[medoid(records, order, fields)])
        available = {m: matches(records[m], gold) for m in panel}
        grades["whole_oracle"].append(max(len(v) for v in available.values()) / len(fields))
        grades["field_oracle"].append(len(set.union(*available.values())) / len(fields))
        filled = {k for k, v in gold.items() if normalize(v) != ""}
        total_fields += len(fields)
        total_populated += len(filled)
        for label, answer in answers.items():
            correct = matches(answer, gold)
            grades[label].append(len(correct) / len(fields))
            populated_hits[label] += len(correct & filled)
            exact[label] += correct == set(fields)
        for model in panel:
            empty[model] += all(normalize(records[model].get(k)) is None for k in fields)
        mixed_sources += len(set(fused["sources"].values())) > 1
        novel_records += all(any(normalize(fused["record"].get(k)) != normalize(records[m].get(k))
                                 for k in fields) for m in panel)
        by_task[task].append(i)
    strongest = max(panel, key=lambda m: mean(grades[m]))
    by_domain = {}
    for task, indices in by_task.items():
        by_domain[task] = {label: mean(grades[label][i] for i in indices)
                           for label in ("field", strongest, "medoid")}
    leave_one_out = []
    for omitted in by_task.values():
        keep = [i for i in range(len(held)) if i not in omitted]
        best = max(mean(grades[m][i] for i in keep) for m in panel)
        leave_one_out.append(mean(grades["field"][i] for i in keep) - best)
    return dict(calibration=calibration, preference=order, fixed_test_best=strongest, cases=len(held),
                fields=total_fields, populated_fields=total_populated, mean_score={k: mean(v) for k, v in grades.items()},
                populated_accuracy={k: v / total_populated for k, v in populated_hits.items()},
                perfect=dict(exact), mixed_sources=mixed_sources, novel_records=novel_records,
                empty_records=dict(empty), vs_best=compare(grades["field"], grades[strongest]),
                vs_medoid=compare(grades["field"], grades["medoid"]), by_task=by_domain,
                leave_one_task_out_delta=[min(leave_one_out), max(leave_one_out)])


def report(cache):
    rows = observations(cache)
    train, held = split(rows)
    return dict(calibration=len(train), purged=len(rows) - len(train) - len(held), held=len(held),
                held_images=len({p for r in held for p in r["images"]}),
                panels=[evaluate(p, train, held) for p in PANELS])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(report(parser.parse_args().cache), indent=2))
