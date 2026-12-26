"""Check actual jq replies, freeze public diagnostics and acquire matched repairs."""

import argparse
import json
import subprocess
from pathlib import Path

from corpus import digest, encode, frozen
from draws import MODELS, capture, direct, messages, program, request, stamp, wire
from inputs import HERE, verify

IMAGE = "python@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db"


def run_native(payload, script, *, mounts=()):
    command = [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--platform=linux/arm64",
        "--read-only",
        "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=8m",
        "--memory=192m",
        "--pids-limit=16",
        "--cpus=1",
        "--user=65534:65534",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        *mounts,
        "--entrypoint=python3",
        "-i",
        IMAGE,
        "-IS",
        "-c",
        script,
    ]
    result = subprocess.run(
        command,
        input=wire(payload),
        text=True,
        capture_output=True,
        timeout=900,
        check=True,
    )
    return json.loads(result.stdout)


def execute(cache, jobs):
    binary = (cache / "jq-linux-arm64").resolve(strict=True)
    verify(binary.name, binary.read_bytes())
    native_input = [
        {"code": code, "inputs": [c["input"] for c in cases]} for code, cases in jobs
    ]
    result = run_native(
        native_input,
        (HERE / "jq_runner.py").read_text(),
        mounts=("--mount", f"type=bind,src={binary},dst=/jq,readonly"),
    )
    if len(result) != len(jobs) or any(
        len(out) != len(cases) for out, (_, cases) in zip(result, jobs, strict=True)
    ):
        raise ValueError("incomplete jq verdicts")
    return result


def passes(out, case):
    return out["status"] == "ok" and encode(out["value"]) == encode(case["expected"])


def grade_filters(cache, submissions):
    jobs = [(code, task["public"] + task["held"]) for code, task in submissions]
    outcomes = execute(cache, jobs)
    for (code, task), (_, cases), outputs in zip(
        submissions, jobs, outcomes, strict=True
    ):
        checks = [passes(out, case) for out, case in zip(outputs, cases, strict=True)]
        cut = len(task["public"])
        yield {
            "available": code is not None,
            "public": checks[:cut],
            "held": checks[cut:],
        }


def bounded(text):
    return text if len(text) <= 800 else text[:797] + "..."


def public_material(cache, tasks, draws):
    jobs = [(program(draws[(t["id"], "qwen")][1]), t["public"]) for t in tasks]
    records, repairs, ids = [], [], []
    for t, observations in zip(tasks, execute(cache, jobs), strict=True):
        _, draw = draws[(t["id"], "qwen")]
        checks = [passes(o, c) for o, c in zip(observations, t["public"], strict=True)]
        record = {"id": t["id"], "checks": checks}
        if not all(checks):
            n = checks.index(False)
            c, o = t["public"][n], observations[n]
            # Distinguish an execution status from a successful JSON string or null.
            actual = (
                "JSON: " + wire(o["value"])
                if o["status"] == "ok"
                else "jq: " + o["status"]
            )
            feedback = {
                "input": bounded(wire(c["input"])),
                "expected": bounded("JSON: " + wire(c["expected"])),
                "actual": bounded(actual),
            }
            original = (
                draw["answer"]
                if draw["stop"] == "stop" and draw["message_role"] == "assistant"
                else ""
            )
            repairs.append(
                {"messages": messages(t), "original": original, "feedback": feedback}
            )
            ids.append(t["id"])
            record.update(firstFailed=n, feedbackSha256=digest(feedback))
        records.append(record)
    formatted = subprocess.check_output(
        ["node", HERE / "format.mjs"], input=wire(repairs), text=True
    )
    return records, dict(zip(ids, json.loads(formatted), strict=True))


def stages(cache, acquire=False):
    tasks = frozen(cache)
    seal, draws = direct(cache, "replay")
    observations, prompts = public_material(cache, tasks, draws)
    report = {
        "directSeal": seal,
        "observations": observations,
        "repairMessagesSha256": digest(prompts),
    }
    if report != json.loads((HERE / "public-observations.json").read_bytes()):
        raise ValueError(
            "public cases or repair prompts differ from frozen observations"
        )
    jobs = {}
    for t in tasks:
        ident = t["id"]
        if ident not in prompts:
            continue
        jobs[(ident, "qwenBlind")] = request("qwen", 113, messages(t))
        for family in MODELS:
            jobs[(ident, family + "Repair")] = request(family, 113, prompts[ident])
    second, retries = capture(
        cache, "retries", jobs, "acquire" if acquire else "replay"
    )
    if {key for key, _ in draws.values()} & {key for key, _ in retries.values()}:
        raise ValueError("duplicate request across stages")
    return tasks, {"direct": seal, "retries": second}, observations, draws | retries


def grades(cache):
    tasks, seals, observations, draws = stages(cache)
    rows = []
    for start in range(0, len(tasks), 8):
        subset = tasks[start : start + 8]
        jobs, targets = [], []
        for t in subset:
            ident = t["id"]
            for task_id, arm in draws:
                if task_id == ident:
                    rid, draw = draws[(ident, arm)]
                    jobs.append((program(draw), t))
                    targets.append((t, arm, stamp(rid, draw)))
        scores = {t["id"]: {} for t in subset}
        for (t, arm, usage), score in zip(
            targets, grade_filters(cache, jobs), strict=True
        ):
            scores[t["id"]][arm] = {**usage, **score}
        for t, obs in zip(
            subset, observations[start : start + len(subset)], strict=True
        ):
            data = scores[t["id"]]
            if t["id"] != obs["id"] or data["qwen"]["public"] != obs["checks"]:
                raise ValueError("graded public checks differ")
            rows.append({"id": t["id"], "split": t["split"], "scores": data})
    return {"seals": seals, "rows": rows}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("public", "retries", "grade"))
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    args = p.parse_args()
    if args.acquire and args.action != "retries":
        p.error("--acquire only applies to retries")
    if args.action == "public":
        tasks = frozen(args.cache)
        seal, draws = direct(args.cache, "replay")
        observations, prompts = public_material(args.cache, tasks, draws)
        result = {
            "directSeal": seal,
            "observations": observations,
            "repairMessagesSha256": digest(prompts),
        }
    elif args.action == "retries":
        _, seals, _, draws = stages(args.cache, args.acquire)
        result = {"seals": seals, "totalRequests": len(draws)}
    else:
        result = grades(args.cache)
    print(json.dumps(result, sort_keys=True, separators=(",", ":")))
