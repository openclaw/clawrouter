"""Measure fallback from a malformed tool call without executing any tools."""
import argparse
import ast
from collections import Counter
import hashlib
import json
import re
from pathlib import Path

TASKS_SHA = "fd8ccfad4d911420d0e3341dbe2fff77d1d341da934248b9bb2bda24ab3a10c8"
MODELS = {
    "gpt": ("gpt-5.2-2025-12-11-FC", "f4c474e6622cfdf002a56e591bdb0b56d1babf489d988849083951d34f38536c"),
    "opus": ("claude-opus-4-5-20251101-FC", "16104320c71982112ea31ef8055baaddd9e80552dcf0552bab531ef4880e569a"),
    "gpt_prompt": ("gpt-5.2-2025-12-11", "3d194af288134bc9a406c09dc79650985db4ed85d698e03ccba4fd0ea31bfd61"),
    "opus_prompt": ("claude-opus-4-5-20251101", "19d236bffbe0be083a424f5be1f78f00c93b5345e217af8bb9fd99c284f0565e"),
}
PAIRS = {"gpt_to_opus": ("gpt", "opus"), "gpt_to_prompt": ("gpt", "gpt_prompt"),
         "opus_to_gpt": ("opus", "gpt"), "opus_to_prompt": ("opus", "opus_prompt")}
DOMAIN = re.compile(r"\b(?:weather|restaurants?|hotels?|flights?|recipes?|music|movies?|films?)\b", re.I)
EXCLUDE = re.compile(r"weapon|military|hacking|crypto|exploit|security|attack|medic|bomb|firearm|malware|vulnerab|missile|rifle|warfare|toxin|virus", re.I)


TRANSFER = re.compile(r"\b(?:books?|libraries|library|translate|translation|time[ -]?zones?|museums?|"
                      r"trains?|buses|bus|subways?|sports? scores?|currency conversion)\b|"
                      r"\bconvert\b[^.!?]{0,60}\b(?:dollars?|euros?|pounds?|meters?|metres?|miles?|"
                      r"kilometers?|kilometres?|fahrenheit|celsius)\b", re.I)


def load_rows(path, digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"unexpected digest: {path.name}")
    return [json.loads(line) for line in data.splitlines()]


def unique(rows):
    indexed = {r["id"]: r for r in rows}
    if len(indexed) != len(rows):
        raise ValueError("duplicate ID")
    return indexed


def archive_path(root, mode, model):
    return root / mode / model / "live" / f"BFCL_v4_live_multiple_{mode}.json"


def question_text(task):
    return " ".join(m["content"] for turn in task["question"] for m in turn if m["role"] == "user")


def eligible(task):
    question = question_text(task)
    return DOMAIN.search(question) and not EXCLUDE.search(question)


def family(task):
    return tuple(sorted(f["name"] for f in task["function"]))


def roster(tasks, transfer):
    first = {key for key, task in tasks.items() if eligible(task)}
    if not transfer:
        return first, len(first)
    known = {family(tasks[key]) for key in first}
    matched = {key for key, task in tasks.items() if key not in first
               and TRANSFER.search(question_text(task)) and not EXCLUDE.search(question_text(task))}
    return {key for key in matched if family(tasks[key]) not in known}, len(matched)


def decode(result):
    if isinstance(result, list) and len(result) == 1 and isinstance(result[0], dict) and len(result[0]) == 1:
        name, args = next(iter(result[0].items()))
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                return None
        return (name, set(args)) if isinstance(args, dict) else None
    if not isinstance(result, str):
        return None
    try:
        node = ast.parse(result.strip(), mode="eval").body
    except (SyntaxError, ValueError, RecursionError):
        return None
    if isinstance(node, ast.List) and len(node.elts) == 1:
        node = node.elts[0]
    if not isinstance(node, ast.Call) or node.args or any(k.arg is None for k in node.keywords):
        return None
    attributes = []
    func = node.func
    while isinstance(func, ast.Attribute):
        attributes.append(func.attr)
        func = func.value
    if not isinstance(func, ast.Name):
        return None
    keys = {k.arg for k in node.keywords}
    if len(keys) != len(node.keywords):
        return None
    return ".".join([func.id, *reversed(attributes)]), keys


def admissible(result, functions):
    call = decode(result)
    if call is None:
        return False
    name, keys = call
    matches = [f for f in functions if name in (f["name"], f["name"].replace(".", "_"))]
    if len(matches) != 1:
        return False
    params = matches[0]["parameters"]
    return set(params.get("required", [])) <= keys <= set(params["properties"])


def blind_panel(tasks, responses, transfer=False):
    if any(set(rows) != set(tasks) for rows in responses.values()):
        raise ValueError("task and prediction rosters differ")
    panel = {}
    ids, _ = roster(tasks, transfer)
    for case in sorted(ids):
        valid = {m: admissible(rows[case]["result"], tasks[case]["function"]) for m, rows in responses.items()}
        panel[case] = {"valid": valid, "choices": {k: b if not valid[a] and valid[b] else a
                                                    for k, (a, b) in PAIRS.items()}}
    return panel


SCORES = {
    "gpt": "55c9353d67da0a97c7e3ec38ef4e8b41c2fedc29a86caafb70cc813298e1431f",
    "opus": "e546eeeba8678d88250ec6ef150a601da16e176b36ec88493fca623c79a7fe0d",
    "gpt_prompt": "c8ed6ff598ad1d6e226a0c21cbfbcad7b53d313a1a7ce79758a859b289695468",
    "opus_prompt": "5945be0b68cc5f1bc89bcf504c150c89e5c5c8f2394595eab0a657a15bc54b1d",
}


def failed_ids(rows, tasks):
    summary, failures = rows[0], unique(rows[1:])
    if (summary["total_count"] != len(tasks) or summary["correct_count"] != len(tasks) - len(failures)
            or not set(failures) <= set(tasks) or any(row["valid"] is not False for row in failures.values())):
        raise ValueError("publisher's failure list does not account for full roster")
    return set(failures)


def usage(responses, calls):
    legs = [responses[worker][case] for case, worker in calls]
    return {"calls": len(legs),
            "input_tokens": sum(x["input_token_count"] for x in legs),
            "output_tokens": sum(x["output_token_count"] for x in legs),
            "summed_seconds": round(sum(x["latency"] for x in legs), 3),
            "nonpositive_latency": sum(x["latency"] <= 0 for x in legs)}


def tally(responses, panel, failures):
    singles = {}
    for worker in MODELS:
        wrong = {case for case in panel if case in failures[worker]}
        singles[worker] = {"correct": len(panel) - len(wrong),
                           "wrong_but_admissible": sum(panel[case]["valid"][worker] for case in wrong),
                           **usage(responses, [(case, worker) for case in panel])}
    policies = {}
    for name, (first, second) in PAIRS.items():
        calls = []
        wins = losses = switches = 0
        for case, state in panel.items():
            calls.append((case, first))
            if not state["valid"][first]:
                calls.append((case, second))
            chosen = state["choices"][name]
            switches += chosen != first
            wins += case in failures[first] and case not in failures[chosen]
            losses += case not in failures[first] and case in failures[chosen]
        policies[name] = {"correct": singles[first]["correct"] + wins - losses, "rescues": wins,
                          "harms": losses, "switches": switches, **usage(responses, calls)}
    oracle = sum(case not in failures["gpt"] or case not in failures["opus"] for case in panel)
    return {"n": len(panel), "singles": singles, "policies": policies, "native_oracle": oracle}


def contrasts(tasks, panel, failures, best_names):
    result = {}
    for control in dict.fromkeys(["opus", "opus_to_prompt", *best_names]):
        wins = losses = 0
        groups = Counter()
        for case, state in panel.items():
            variant = state["choices"]["opus_to_gpt"]
            baseline = state["choices"].get(control, control)
            delta = int(case not in failures[variant]) - int(case not in failures[baseline])
            groups[family(tasks[case])] += delta
            wins += delta > 0
            losses += delta < 0
        result[control] = {"wins": wins, "losses": losses, "families_up": sum(v > 0 for v in groups.values()),
                           "families_down": sum(v < 0 for v in groups.values()),
                           "max_family_delta": max(groups.values(), default=0)}
    return result


def report(root, tasks, responses, panel, transfer):
    failures = {k: failed_ids(load_rows(archive_path(root, "score", model), SCORES[k]), tasks)
                for k, (model, _) in MODELS.items()}
    result = tally(responses, panel, failures)
    best = max(s["correct"] for s in result["singles"].values())
    best_names = [m for m, s in result["singles"].items() if s["correct"] == best]
    return {**result, "eligible_before_family_exclusion": roster(tasks, transfer)[1],
            "unique_questions": len({question_text(tasks[case]).strip() for case in panel}),
            "tool_name_sets": len({family(tasks[case]) for case in panel}),
            "opus_to_gpt_vs": contrasts(tasks, panel, failures, best_names)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tasks", type=Path)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--choices-only", action="store_true")
    parser.add_argument("--transfer", action="store_true")
    args = parser.parse_args()
    tasks = unique(load_rows(args.tasks, TASKS_SHA))
    responses = {key: unique(load_rows(archive_path(args.snapshot, "result", model), digest))
                 for key, (model, digest) in MODELS.items()}
    choices = blind_panel(tasks, responses, args.transfer)
    if args.choices_only:
        print(json.dumps(choices, sort_keys=True))
    else:
        print(json.dumps(report(args.snapshot, tasks, responses, choices, args.transfer), indent=2))


if __name__ == "__main__":
    main()
