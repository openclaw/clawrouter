"""Reconcile the published pilot's one erroneous public verdict without redrawing drafts."""

import argparse
import json
from pathlib import Path

from checks import grade, qualify
from study import (
    ARMS,
    JUDGE,
    MODELS,
    checked_run,
    first_message,
    key,
    run,
    sources,
)

AFFECTED = ("bytes", JUDGE)
ORIGINAL_PIN = "54c70108fb0120dcb7a15516b7af9b20825ee634811d8bbd5f3a40d017ee6a34"


class PartialCorrection:
    def __init__(self, original, extra, initial, draft_message):
        if len(extra.done) > 6:
            raise ValueError("six-request correction budget exhausted")
        self.original = original
        self.extra = extra
        self.initial = initial
        self.draft_message = draft_message
        self.done = {}

    def ask(self, req, *, project):
        k = key(req)
        if k in self.original:
            record = self.original[k]
        else:
            if (
                len(req["messages"]) != 3
                or req["messages"][1] != self.draft_message
                or req["messages"][0] != self.initial
            ):
                raise ValueError("correction attempted outside the affected draft")
            if k not in self.extra.done and len(self.extra.done) >= 6:
                raise ValueError("six-request correction budget exhausted")
            record = self.extra.ask(req, project=project)
        self.done[k] = record
        return record


def reconcile(cache, mode):
    inputs = sources(cache)
    path = cache / "calls.jsonl"
    sealed = path.with_name(path.name + ".sha256").read_text().strip()
    if sealed != ORIGINAL_PIN:
        raise ValueError("not the frozen initial run")

    def compare_with_original(items, original):
        if len(original.done) != 56:
            raise ValueError("incomplete original experiment")
        public = qualify({AFFECTED[0]: items[AFFECTED[0]]})[AFFECTED[0]]["public"]
        as_sent = grade(None, public)
        observed = run(inputs, original, reported_public={AFFECTED: as_sent})
        affected = next(
            b for b in observed["blocks"] if (b["task"], b["root"]) == AFFECTED
        )
        draft_id = affected["arms"]["draft"]["requests"][0]
        draft_message = {
            "role": "assistant",
            "content": original.done[draft_id]["answer"],
        }

        def evaluate(items, supplement):
            initial = first_message(AFFECTED[0], items[AFFECTED[0]]["parent"], public)
            overlay = PartialCorrection(
                original.done, supplement, initial, draft_message
            )
            corrected = run(items, overlay)
            if not supplement.done.keys() <= overlay.done.keys():
                raise ValueError("unrelated correction receipt")
            # Every unaffected block is bit-for-bit the same, including request keys.
            for before, after in zip(
                observed["blocks"], corrected["blocks"], strict=True
            ):
                if (before["task"], before["root"]) != AFFECTED and before != after:
                    raise ValueError("an unaffected block changed")
            corrected["original_journal_sha256"] = ORIGINAL_PIN
            corrected["original_distinct_calls"] = len(original.done)
            corrected["additional_calls"] = len(supplement.done)
            corrected["physically_executed_calls"] = len(original.done) + len(
                supplement.done
            )
            corrected["as_sent"] = {
                "task": AFFECTED[0],
                "root": AFFECTED[1],
                "verdict": as_sent,
                "affected_raw": {arm: affected["arms"][arm]["raw"] for arm in ARMS},
                "totals": observed["totals"],
            }
            return corrected

        result = checked_run(
            inputs, cache / "correction.jsonl", mode, evaluate=evaluate, models=MODELS
        )
        result["correction_journal_sha256"] = result.pop("journal_sha256")
        return result

    result = checked_run(
        inputs,
        path,
        "replay",
        ORIGINAL_PIN,
        evaluate=compare_with_original,
        models=MODELS,
    )
    result.pop("journal_sha256")
    return result


if __name__ == "__main__":
    import subprocess

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    out = reconcile(args.cache, args.mode)
    out["runtime"] = subprocess.check_output(
        ["deno", "--version"], text=True
    ).splitlines()[0]
    print(json.dumps(out, sort_keys=True, indent=2, ensure_ascii=False))
