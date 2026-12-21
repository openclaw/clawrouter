"""Measure recorded changes after MINT critiques. No recorded actions are executed."""
import argparse
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import random
from statistics import mean

SELF = "gpt-3.5-turbo-16k-0613"
CRITICS = (SELF, "gpt-4-0613", "Llama-2-70b-chat-hf", "claude-instant-1")
SIZES = {"gsm8k": 48, "hotpotqa": 43, "alfworld": 134}
MARKER = "\nExpert feedback:\n"
FILES = json.loads(Path(__file__).with_name("files.json").read_text())


@dataclass(frozen=True)
class Trial:
    success: bool
    error: bool
    context_error: bool
    opening: tuple | None
    prefix: tuple | None
    note: str | None
    next_action: str | None
    wrong: bool
    next_success: bool
    turns: int
    actor_tokens: int | None
    reviewer_tokens: int | None


def tokens(counter, prefix=""):
    values = [counter.get(prefix + k) for k in ("prompt_tokens", "completion_tokens", "total_tokens")]
    if all(v is None for v in values):
        return None
    if (any(type(v) is not int or v < 0 for v in values) or sum(values[:2]) != values[2]):
        raise ValueError("incomplete or inconsistent recorded token counts")
    return values[2] or None


def observe(state, critic):
    if state["finished"] is not True or type(state["success"]) is not bool:
        raise ValueError("expected a terminal native outcome")
    h = state["history"]
    if any(set(m) != {"role", "content"} or m.get("role") != ("user" if i % 2 == 0 else "assistant")
           or not isinstance(m.get("content"), str) for i, m in enumerate(h)):
        raise ValueError("unexpected stored dialogue shape")
    opening = tuple(m["content"] for m in h[:2]) if len(h) >= 2 else None
    prefix = note = next_action = None
    wrong = False
    if len(h) > 2 and h[2]["content"].startswith("Observation:\n"):
        observation, marker, feedback = h[2]["content"].partition(MARKER)
        prefix = (*opening, observation)
        note = feedback if marker and feedback.strip() else None
        wrong = observation.startswith("Observation:\nYour answer is wrong.\n")
        if len(h) > 3:
            next_action = h[3]["content"]
    counter = state["token_counter"]
    review_tokens = tokens(counter, "feedback_")
    if critic == "None" or (len(h) == 2 and state["success"]):
        if review_tokens:
            raise ValueError("unexpected reviewer usage for an unreviewed success or control")
        review_tokens = 0
    error = state.get("error") or ""
    return Trial(state["success"], bool(error), "maximum context length" in error.lower(), opening, prefix, note, next_action, wrong,
                 next_action is not None and len(h) == 4 and state["success"], len(h) // 2,
                 tokens(counter), review_tokens)


def load(root, domain):
    arms, reference = {}, None
    for critic in ("None", *CRITICS):
        name = f"{critic}-{domain}.jsonl"
        local = root / name
        data = (local if local.is_file() else root / FILES[name]["path"]).read_bytes()
        blob = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
        if len(data) != FILES[name]["size"] or blob != FILES[name]["sha"]:
            raise ValueError(f"trajectory content differs: {name}")
        tasks, trials = {}, {}
        for line in data.splitlines():
            record = json.loads(line)
            task = record["task"]
            key = task["task_id"]
            if key in tasks:
                raise ValueError("duplicate task")
            tasks[key] = task
            trials[key] = observe(record["state"], critic)
        if len(tasks) != SIZES[domain] or (reference is not None and tasks != reference):
            raise ValueError("task definitions or coverage differ")
        reference = tasks
        arms[critic] = trials
    return arms


def contrast(pairs, attr="success"):
    if not pairs:
        return {"tasks": 0}
    deltas = [int(getattr(b, attr)) - int(getattr(a, attr)) for a, b in pairs]
    rng = random.Random(20261221)
    bootstrap = sorted(mean(rng.choices(deltas, k=len(deltas))) for _ in range(3000))
    return {"tasks": len(pairs), "control": sum(getattr(a, attr) for a, _ in pairs),
            "reviewed": sum(getattr(b, attr) for _, b in pairs), "delta": mean(deltas),
            "rescues": deltas.count(1), "losses": deltas.count(-1), "interval": [bootstrap[74], bootstrap[2924]]}


def summary(trials):
    rows = list(trials.values())
    out = dict(tasks=len(rows), success=sum(r.success for r in rows), errors=sum(r.error for r in rows),
               context_errors=sum(r.context_error for r in rows), actor_turns=sum(r.turns for r in rows),
               first_notes=sum(r.note is not None for r in rows))
    for field in ("actor_tokens", "reviewer_tokens"):
        values = [getattr(r, field) for r in rows]
        out[field] = None if None in values else sum(values)
        out[field + "_missing"] = values.count(None)
    return out


def compare(control, arm):
    pairs = [(control[k], arm[k]) for k in control]
    opening = [(a, b) for a, b in pairs if a.opening is not None and a.opening == b.opening]
    matched = [(a, b) for a, b in opening if a.prefix is not None and a.prefix == b.prefix]
    notes = [(a, b) for a, b in matched if a.note is not None and b.note is not None]
    acted = [(a, b) for a, b in notes if a.next_action is not None and b.next_action is not None]
    wrong = [(a, b) for a, b in notes if a.wrong]
    return {"both_notes_without_context_error": contrast([(a, b) for a, b in notes if not a.context_error and not b.context_error]),
            "control_context_error_to_success": sum(a.context_error and b.success for a, b in notes),
            "success_to_reviewer_context_error": sum(a.success and b.context_error for a, b in notes),
            "unconditional": contrast(pairs), "matching_openings": len(opening), "matching_observations": len(matched),
            "with_both_notes": contrast(notes), "both_next_actions": len(acted),
            "different_notes": sum(a.note != b.note for a, b in notes),
            "different_next_assistant_texts": sum(a.next_action != b.next_action for a, b in acted),
            "next_success": contrast(notes, "next_success"), "following_wrong_proposal": contrast(wrong, "next_success")}


def measure(arms):
    common = [k for k, row in arms[SELF].items() if row.prefix is not None
              and all(arms[c][k].prefix == row.prefix and arms[c][k].note is not None for c in CRITICS)]
    return {"arms": {c: summary(v) for c, v in arms.items()},
            "vs_same_family": {c: compare(arms[SELF], arms[c]) for c in CRITICS[1:]},
            "vs_environment_only": {c: contrast([(arms["None"][k], v) for k, v in arms[c].items()]) for c in CRITICS},
            "common_support": {"tasks": len(common), "success": {c: sum(arms[c][k].success for k in common) for c in CRITICS}}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    root = parser.parse_args().cache
    print(json.dumps({domain: measure(load(root, domain)) for domain in SIZES}, indent=2))
