"""Isolate the effect of a literal example label on disputed entity choices."""

import argparse
import json
from collections import Counter
from pathlib import Path

from entity_runoff import adjudicate, disputes, judge_requests, prior_reads, reading
from qampari import FAMILIES, cost
from retrieval_width import paired, transfer_cases, validate_cached_reading
from shadowlink import title
from synthesize import checked_run, key

EXAMPLE = 'Return only a JSON object {"choice":"C1"} with the chosen candidate label.'
ENDINGS = {
    "C2": EXAMPLE.replace("C1", "C2"),
    "neutral": "Return only a JSON object whose single key is choice and whose value is the chosen candidate label.",
}


def variant(request, arm):
    messages = request["messages"]
    first = messages[0]
    if first["role"] != "system" or not first["content"].endswith(EXAMPLE):
        raise ValueError("unexpected baseline instruction")
    instruction = first["content"].removesuffix(EXAMPLE) + ENDINGS[arm]
    return {**request, "messages": [{**first, "content": instruction}, *messages[1:]]}


def evidence(data, journal):
    cases, rows = data
    _, originals = disputes(cases, rows, journal)
    plans = {}
    for i, (c, r) in enumerate(zip(cases, rows, strict=True)):
        a, b = r["llama", 8][0], r["qwen", 8][0]
        if a is None or b is None or a == b:
            continue
        prompts = judge_requests(
            c.before, c.mention, c.after, [(u, title(u)) for u in (a, b)]
        )
        plans[i] = prompts, originals[i, b]
    if len(plans) != 26:
        raise ValueError("disputed pairs differ from the sealed panel")
    return {"plans": plans}


def evaluate(data, journal):
    cases, rows, plans = data
    requests = {
        (i, display, arm): (variant(req, arm), labels)
        for i, (prompts, _) in plans.items()
        for display, (req, labels) in enumerate(prompts)
        for arm in ENDINGS
    }
    ids = {key(req) for req, _ in requests.values()}
    if len(ids) != len(requests) or not journal.done.keys() <= ids:
        raise ValueError("duplicate or foreign example request")
    for receipt in journal.done.values():
        validate_cached_reading(receipt, FAMILIES["llama"])
    ballots = {tag: reading(journal, item) for tag, item in requests.items()}
    metrics = {}
    decisions = {}
    for arm in ("C1", *ENDINGS):
        labels, changes, counts, chosen, used = Counter(), Counter(), Counter(), [], []
        for i, r in enumerate(rows):
            lead, first = r["llama", 8]
            peer, second = r["qwen", 8]
            used.extend([first, second])
            votes = []
            if i in plans:
                prompts, old = plans[i]
                votes = old if arm == "C1" else [ballots[i, k, arm] for k in (0, 1)]
                ordinal_change = 0
                for (_, mapping), (prior, _), (value, _) in zip(
                    prompts, old, votes, strict=True
                ):
                    inverse = {v: k for k, v in mapping.items()}
                    before, after = (
                        inverse.get(prior, "invalid"),
                        inverse.get(value, "invalid"),
                    )
                    labels[after] += 1
                    changes[f"{before}_to_{after}"] += 1
                    ordinal_change += int(after == "C1") - int(before == "C1")
                counts["fewer_C1"] += ordinal_change < 0
                counts["more_C1"] += ordinal_change > 0
                counts["same_C1_count"] += ordinal_change == 0
                counts["order_changed_entity"] += votes[0][0] != votes[1][0]
                counts["any_invalid"] += any(v is None for v, _ in votes)

            def judge(k, votes=votes, used=used):
                v, receipt = votes[k]
                used.append(receipt)
                return v

            chosen.append(adjudicate(lead, peer, judge))
        metrics[arm] = {
            "labels": labels,
            "vs_original_labels": changes,
            "pairs": counts,
            "correct": sum(a == c.gold for c, a in zip(cases, chosen, strict=True)),
            "vs_lead": paired(cases, [r["llama", 8][0] for r in rows], chosen),
            "serving": cost(used),
        }
        decisions[arm] = chosen
    return {
        "cases": len(cases),
        "disputes": len(plans),
        "arms": metrics,
        "vs_original_choices": {
            arm: paired(cases, decisions["C1"], decisions[arm]) for arm in ENDINGS
        },
        "acquisition": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for name in ("cache", "width_journal", "runoff_journal", "journal"):
        p.add_argument(name, type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    cases = transfer_cases(a.cache)
    d = Path(__file__).parent

    def pin(filename):
        return json.loads((d / filename).read_bytes())["journal_sha256"]

    prior = checked_run(
        cases,
        a.width_journal,
        "replay",
        pin("retrieval-width-results.json"),
        evaluate=prior_reads,
    )
    rows = prior["rows"]
    old = checked_run(
        (cases, rows),
        a.runoff_journal,
        "replay",
        pin("entity-runoff-results.json"),
        evaluate=evidence,
    )
    result = checked_run(
        (cases, rows, old["plans"]),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=[FAMILIES["llama"]],
    )
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
