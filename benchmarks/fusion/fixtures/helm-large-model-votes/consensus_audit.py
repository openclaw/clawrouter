"""Measure whether similar-looking options identify GPT/Claude consensus errors."""

import argparse
import hashlib
import json
import re
from collections import Counter
from fractions import Fraction
from pathlib import Path

from verify import FILES, path_for, project_run, sources
from votes import HERE, LETTERS, SUBJECTS, digest, identity, read_lines, require

FOLLOWUP = ("logical_fallacies", "philosophy", "prehistory", "global_facts")
READERS = ("gpt", "claude", "llama")


def project(directory, manifest, subjects):
    entries = [r for r in manifest if r["model"] in READERS]
    required = {(s, m, f) for s in subjects for m in READERS for f in FILES}
    require(
        len(entries) == len(required)
        and {(r["task"], r["model"], r["file"]) for r in entries} == required,
        "incomplete panel manifest",
    )
    files = {}
    for r in entries:
        data = path_for(directory, r).read_bytes()
        require(digest(data) == r["sha256"], "source checksum mismatch")
        files.setdefault((r["task"], r["model"]), {})[r["file"]] = json.loads(data)
    rows = []
    for s in subjects:
        runs = {m: project_run(s, files[s, m]) for m in READERS}
        info = {}
        for m in READERS:
            current = {}
            for state in files[s, m]["scenario_state.json"]["request_states"]:
                inst = state["instance"]
                question = inst["input"]["text"]
                options = [x["output"]["text"] for x in inst["references"]]
                k = identity(s, question, options)
                request = {
                    key: v
                    for key, v in state["request"].items()
                    if key not in ("model", "model_deployment")
                }
                current[k] = (identity("", question, options), options, request)
            require(not info or current == info, "rendered model requests differ")
            info = current
        for k, (source, options, _) in info.items():
            gold = {runs[m][k][0] for m in READERS}
            require(len(gold) == 1, "reference mismatch")
            rows.append(
                {
                    "id": k,
                    "source": source,
                    "subject": s,
                    "options": options,
                    "gold": gold.pop(),
                    "answers": [runs[m][k][1] for m in READERS],
                }
            )
    return rows


def ambiguity(options, answer):
    words = [set(re.findall(r"\w+", text.casefold())) for text in options]
    i = LETTERS.index(answer)
    return max(
        (
            Fraction(len(words[i] & w), len(words[i] | w))
            if words[i] | w
            else Fraction(0)
        )
        for j, w in enumerate(words)
        if j != i
    )


def summarize(rows):
    agreements = [
        r
        for r in rows
        if r["answers"][0] is not None and r["answers"][0] == r["answers"][1]
    ]
    ordered = sorted(
        agreements,
        key=lambda r: (
            -ambiguity(r["options"], r["answers"][0]),
            hashlib.sha256(("helm-option-audit-v1" + r["id"]).encode()).digest(),
        ),
    )
    accepted = {r["id"] for r in ordered[: len(ordered) // 10]}
    metrics = Counter()
    for r in rows:
        g, c, l = r["answers"]
        gold = r["gold"][0]
        agree = g is not None and g == c
        audit = r["id"] in accepted
        before = g if agree else l
        after = l if audit else before
        metrics.update(
            {
                "cases": 1,
                "agreements": agree,
                "peer_disagreements_or_abstentions": not agree,
                "agreement_errors": agree and g != gold,
                "recoverable_agreement_errors": agree and g != gold and l == gold,
                "correct_agreements_lost_if_overridden": agree
                and g == gold
                and l != gold,
                "disputed_both_peers_wrong": not agree and g != gold and c != gold,
                "disputed_both_wrong_dense_correct": not agree
                and g != gold
                and c != gold
                and l == gold,
                "disputed_one_peer_correct": not agree and gold in (g, c),
                "disputed_one_correct_dense_correct": not agree
                and gold in (g, c)
                and l == gold,
                "all_three_wrong": gold not in (g, c, l),
                "oracle_correct": gold in (g, c, l),
                "gpt": g == gold,
                "claude": c == gold,
                "llama": l == gold,
                "agreement_route": before == gold,
                "route_rescues_vs_llama": before == gold and l != gold,
                "route_harms_vs_llama": before != gold and l == gold,
                "audited_route": after == gold,
                "audits": audit,
                "audit_rescues": before != gold and after == gold,
                "audit_harms": before == gold and after != gold,
                "route_calls": 2 + int(not agree),
                "audited_calls": 2 + int(not agree or audit),
            }
        )
    net = (
        metrics["recoverable_agreement_errors"]
        - metrics["correct_agreements_lost_if_overridden"]
    )
    return dict(
        metrics,
        uniform_expected_net=(net * len(accepted) / len(ordered) if ordered else 0),
    )


def panels(directory):
    seen = set()
    reports = {}
    for name, subjects, folder, manifest in (
        ("original", SUBJECTS, directory, sources()),
        (
            "followup",
            FOLLOWUP,
            directory / "confidence-transfer",
            read_lines(HERE / "consensus-transfer-sources.jsonl"),
        ),
    ):
        rows = project(folder, manifest, subjects)
        current = {r["source"] for r in rows}
        eligible = [r for r in rows if len(r["gold"]) == 1 and r["source"] not in seen]
        require(
            len({r["source"] for r in eligible}) == len(eligible),
            "duplicate eligible source",
        )
        seen.update(current)
        by_subject = {
            s: summarize([r for r in eligible if r["subject"] == s]) for s in subjects
        }
        total = Counter()
        for subject in by_subject.values():
            total.update(subject)
        reports[name] = {
            "source_rows": len(rows),
            "excluded": len(rows) - len(eligible),
            "subjects": by_subject,
            "total": total,
        }
    return reports


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    print(json.dumps(panels(p.parse_args().directory), indent=2, sort_keys=True))
