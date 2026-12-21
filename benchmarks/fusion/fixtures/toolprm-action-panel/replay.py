"""Offline replay of published, paired next-action preferences. Python 3.10+."""

import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODELS = (
    "Qwen_Qwen3-Coder-Next",
    "Reward-Reasoning_RRM-7B",
    "nvidia_Llama-3_3-Nemotron-Super-49B-GenRM",
)
SLOTS = (("Action1", "Action2"), ("Assistant 1", "Assistant 2"), ("response_1", "response_2"))
KEY = r'(?<!\\)"chosen action"'
FINAL = re.compile(r'(?:^|[,\n])\s*' + KEY + r'\s*:\s*"(Action[12])"\s*}\s*\Z')


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def load_object(root, manifest, name):
    raw = (root / name).read_bytes()
    blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    if manifest[name] != {"size": len(raw), "sha": blob}:
        raise ValueError(f"Published object mismatch: {name}")
    return json.loads(raw)


def diagnostic_label(text):
    """Post-hoc diagnostic for a single final member, never a runtime parser."""
    match = FINAL.search(text) if len(re.findall(KEY, text)) == 1 else None
    return match[1] if match else None


def canonical_vote(correct_slot, chosen_slot, slots, gold_id):
    # The producer records the right candidate's randomized position, independently for each judge.
    if correct_slot not in slots:
        raise ValueError("Unknown gold slot")
    if chosen_slot is None:
        return None
    if chosen_slot not in slots:
        raise ValueError("Unknown prediction label")
    return gold_id if chosen_slot == correct_slot else 1 - gold_id


def policies(qwen, rrm, nemotron, rank, local):
    # Inputs are opaque candidate IDs (0/1) or None. No policy receives the evaluation key.
    consult_third = qwen != rrm
    majority = qwen if qwen == rrm else nemotron if nemotron in (qwen, rrm) else None
    fallback = qwen if qwen is not None else nemotron
    first = qwen if qwen is not None else local
    extreme = rank in (1, 6)
    return {
        "qwen": (qwen, 1), "rrm": (rrm, 1), "nemotron": (nemotron, 1),
        "majority": (majority, 2 + consult_third),
        "qwen_then_nemotron": (fallback, 1 + (qwen is None)),
        "qwen_then_nemotron_then_rrm": (fallback if fallback is not None else rrm,
                                        1 + (qwen is None) + (fallback is None)),
        "extreme_rank": (nemotron if extreme or qwen is None else qwen, 1 + (not extreme)),
        "same_output": (first, 1),
        "same_output_then_nemotron": (first if first is not None else nemotron, 1 + (first is None)),
    }


def evaluate(root):
    manifest = json.loads((HERE / "manifest.json").read_text())
    seen = set()
    results = {}
    for dataset in ("tooltalk", "ToolSandbox", "GTA", "bfcl"):
        cases = load_object(root, manifest, f"data/prmbench_{dataset}.json")
        judges = [load_object(root, manifest, f"results/prmbench_{dataset}_{model}.json") for model in MODELS]
        evidence = Counter()
        totals = {}
        groups = {}
        for case, q, r, n in zip(cases, *judges, strict=True):
            for saved in (q, r, n):
                if any(saved.get(k) != v or k not in saved for k, v in case.items()):
                    raise ValueError(f"Unpaired judge row in {dataset}")
            good, bad = (canonical(case[k]) for k in ("action_chosen", "action_rejected"))
            if good == bad:
                raise ValueError("Identical alternatives")
            pair = sorted((good, bad))
            identity = canonical([case["history"], case["functions"], pair])
            evidence["repeated_inputs"] += identity in seen
            seen.add(identity)
            gold = pair.index(good)
            raw_q = (q["judgment_result"] or {}).get("chosen action")
            labels = (raw_q, r["predicted_label"], n["predicted_label"])
            votes = [canonical_vote(row["ground_truth"], pick, slots, gold)
                     for row, pick, slots in zip((q, r, n), labels, SLOTS)]
            if any(int(vote == gold) != row["correct"] for vote, row in zip(votes, (q, r, n))):
                raise ValueError("Recorded correctness disagrees with reconstructed preference")
            rank = n["ranking_score"]
            if rank is not None and (type(rank) is not int or not 1 <= rank <= 6):
                raise ValueError("Invalid ordinal rank")
            expected = None if rank is None else SLOTS[2][int(rank > 3)]
            if labels[2] != expected:
                raise ValueError("Rank disagrees with published preference")
            local = None
            if raw_q is None:
                evidence["nonempty_unparsed_qwen"] += bool(q["qwen3_output"].strip())
                local = canonical_vote(q["ground_truth"], diagnostic_label(q["qwen3_output"]), SLOTS[0], gold)
                evidence["diagnostic_labels"] += local is not None
            evidence["missing_rank"] += rank is None
            evidence["extreme_rank"] += rank in (1, 6)
            choices = policies(*votes, rank, local)
            first_slot = canonical_vote(q["ground_truth"], SLOTS[0][0], SLOTS[0], gold)
            choices["first_displayed"] = (first_slot, 0)
            group = groups.setdefault(identity, {"labels": set(), "rows": 0, "scores": Counter()})
            group["labels"].add(gold)
            group["rows"] += 1
            primary, baseline = votes[0], choices["same_output"][0]
            for name, (decision, calls) in choices.items():
                group["scores"][name] += decision == gold
                totals.setdefault(name, Counter()).update({
                    "correct": decision == gold, "wrong": decision is not None and decision != gold,
                    "abstained": decision is None, "calls": calls,
                    "gains_vs_qwen": decision == gold and primary != gold,
                    "losses_vs_qwen": decision != gold and primary == gold,
                    "gains_vs_same_output": decision == gold and baseline != gold,
                    "losses_vs_same_output": decision != gold and baseline == gold,
                    "correct_with_rank": rank is not None and decision == gold,
                    "correct_without_rank": rank is None and decision == gold,
                })
        for name in totals:
            totals[name]["mean_accuracy_per_history_catalog_action_pair"] = sum(
                g["scores"][name] / g["rows"] for g in groups.values()) / len(groups)
        evidence["distinct_history_catalog_action_pairs"] = len(groups)
        evidence["conflicting_gold_inputs"] = sum(len(g["labels"]) > 1 for g in groups.values())
        results[dataset] = {"cases": len(cases), "evidence": evidence, "policies": totals}
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="local root with original data/ and results/ files")
    print(json.dumps(evaluate(parser.parse_args().archive), indent=2))
