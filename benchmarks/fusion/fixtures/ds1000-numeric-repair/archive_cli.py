"""Replay the two local fallbacks from an actual saved GPT-4o answer through checked-text."""

import argparse
import hashlib
import json
from pathlib import Path

from cli_material import replay_cli
from direct_pair import complete
from numeric_study import delivered, original_messages, read, record

# The imports above install the shared fixture path.
# isort: split
from replay import MODELS, pinned


def stream(cache):
    tasks, anchors, llama, seals = complete(cache, "replay")
    grades = read("direct-pair-grades.json")
    if grades["seals"] != seals:
        raise ValueError("direct grades are from different sealed draws")
    archived = read("archive-baselines.json")["rows"]
    extra = read("archive-sympy.json")
    submissions = list(map(json.loads, pinned(cache, MODELS["4o"], False).splitlines()))
    for task, row, archive in zip(tasks, grades["rows"], archived, strict=True):
        ident = task["metadata"]["problem_id"]
        assignment = submissions[ident]
        if (
            assignment["metadata"] != task["metadata"]
            or row["id"] != ident
            or archive["id"] != ident
        ):
            raise ValueError("wrong archive or local assignment")
        text = assignment["code"][0]
        if (
            hashlib.sha256(text.encode()).hexdigest()
            != archive["scores"]["4o"]["answer_sha256"]
        ):
            raise ValueError("saved GPT-4o answer differs from graded answer")
        supplemental = ident == extra["row"]["id"]
        if supplemental:
            for model, digest in extra["archiveAnswers"].items():
                if archive["scores"][model]["answer_sha256"] != digest:
                    raise ValueError("archived answer differs from supplemental grade")
            for model, request_id in (
                ("qwen", extra["request"]),
                ("llama", extra["llamaRequest"]),
            ):
                source = row["scores"][model]
                if (source["request"], source["answer_sha256"]) != (
                    request_id,
                    extra["localAnswers"][model],
                ):
                    raise ValueError("local answer differs from supplemental grade")
        scores = extra["row"]["scores"] if supplemental else archive["scores"]
        anchor = scores["4o"]
        if (
            not isinstance(anchor["public"], bool)
            or not isinstance(anchor["full"], bool)
            or None in anchor["held"]
        ):
            raise ValueError("archived lead has an unresolved verdict")
        draws = {
            "anchor": {
                "text": text,
                "usable": True,
                "public": anchor["public"],
                "full": anchor["full"],
                "held": all(anchor["held"]),
            }
        }
        messages = original_messages(task)
        for model, (rid, native) in (
            ("qwen", record(anchors, str(ident))),
            ("llama", llama[ident]),
        ):
            source = row["scores"][model]
            if (
                source["request"] != rid
                or source["answer_sha256"]
                != hashlib.sha256(native["answer"].encode()).hexdigest()
            ):
                raise ValueError("peer answer differs from graded answer")
            score = (
                scores["local" if model == "qwen" else "llama"]
                if supplemental
                else source
            )
            draws[model + "Blind"] = {
                "text": native["answer"],
                "usable": delivered(native) is not None,
                "stop": native["stop"],
                "public": score["public"],
                "full": score["full"],
                "held": all(score["held"]),
                "messages": messages,
                "promptTokens": native["prompt_tokens"],
                "outputTokens": native["output_tokens"],
            }
        yield {
            "id": ident,
            "library": row["library"],
            "messages": messages,
            "feedback": None,
            "draws": draws,
        }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    replay_cli(stream(p.parse_args().cache), "archived-lead")
