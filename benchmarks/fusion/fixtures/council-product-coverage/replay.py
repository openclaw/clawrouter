"""Audit retained product-report judgments and the inputs shared by both fusion workflows."""

import argparse
import csv
import hashlib
import io
import json
import statistics
import tarfile
from collections import Counter
from pathlib import Path

ARCHIVE_SHA = "a16a4bd9b750922bda4b08ea9d1db6152f15831322870a8c67eb890161059e27"
POOL = ("gpt-5.6-sol", "gemini-3.8-flash", "claude-opus-5")
COUNCIL, DIRECT, SOLO = "reference_council", "direct", "grok_solo"
PANEL = {"DRACO-007", "DRACO-008", "DRACO-069", "DRACO-081", "DRACO-088"}


def verified_decoder(archive):
    texts = json.load(archive.extractfile("anc/data_texts.json"))
    index = json.load(archive.extractfile("anc/data_records.json"))
    if index["format"] != "llm-council-shared-text-v1":
        raise ValueError("unexpected record format")

    def expand(v):
        if isinstance(v, list):
            return [expand(i) for i in v]
        if isinstance(v, dict):
            if set(v) == {"$text"}:
                return texts[v["$text"]]
            if set(v) == {"$json"}:
                return json.dumps(expand(v["$json"]), ensure_ascii=False)
            return {k: expand(i) for k, i in v.items()}
        return v

    def record(name):
        source = index["records"][name]
        result = expand(source["data"])
        canonical = json.dumps(
            result, ensure_ascii=False, separators=(",", ":")
        ).encode()
        if (
            hashlib.sha256(canonical).hexdigest() != source["sha256"]
            or result["status"] != "ok"
        ):
            raise ValueError("invalid retained record: " + name)
        return result

    return record


def keyed(rows, key):
    out = {}
    for row in rows:
        value = key(row)
        if value in out:
            raise ValueError("duplicate source row")
        out[value] = row
    return out


def message_data(record):
    req = record["request"]
    messages = req.get("input", req.get("messages"))
    if len(messages) != 1 or messages[0]["role"] != "user":
        raise ValueError("unexpected workflow input")
    return json.loads(messages[0]["content"])


def judgments(record, ids):
    rows = keyed(record["judgment"]["criteria"], lambda x: x["id"])
    if set(rows) != set(ids):
        raise ValueError("criterion identifiers differ")
    scores = {cid: row["score"] for cid, row in rows.items()}
    if any(type(v) is not int or not 0 <= v <= 4 for v in scores.values()):
        raise ValueError("invalid criterion score")
    return scores


def signed_score(weights, points):
    positive = sum(w for w in weights.values() if w > 0)
    return 100 * sum(w * points[cid] for cid, w in weights.items()) / (4 * positive)


def coverage(weights, scores):
    cells = [Counter({"criteria": 0, COUNCIL: 0, DIRECT: 0, SOLO: 0}) for _ in range(4)]
    for cid, w in weights.items():
        if w <= 0:
            continue
        support = sum(scores[arm][cid] >= 3 for arm in POOL)
        cell = cells[support]
        cell["criteria"] += 1
        for arm in (COUNCIL, DIRECT, SOLO):
            cell[arm] += scores[arm][cid] >= 3
    return cells


def total_tokens(record):
    usage = record["usage"]
    if "total_tokens" in usage:
        return usage["total_tokens"]
    return sum(
        usage[k]
        for k in (
            "input_tokens",
            "output_tokens",
            "cache_creation_input_tokens",
            "cache_read_input_tokens",
        )
    )


def summarize(tasks):
    if not tasks:
        return {"tasks": 0}
    means = {
        arm: round(statistics.mean(r["scores"][arm] for r in tasks), 3)
        for arm in (*POOL, COUNCIL, DIRECT, SOLO)
    }
    deltas = [r["scores"][COUNCIL] - r["scores"][DIRECT] for r in tasks]
    return {
        "tasks": len(tasks),
        "mean_scores": means,
        "whole_candidate_oracle_mean": round(
            statistics.mean(max(r["scores"][m] for m in POOL) for r in tasks), 3
        ),
        "council_above_every_candidate": sum(
            r["scores"][COUNCIL] > max(r["scores"][m] for m in POOL) for r in tasks
        ),
        "direct_above_every_candidate": sum(
            r["scores"][DIRECT] > max(r["scores"][m] for m in POOL) for r in tasks
        ),
        "direct_above_all_four_solos": sum(
            r["scores"][DIRECT] > max(r["scores"][m] for m in (*POOL, SOLO))
            for r in tasks
        ),
        "direct_minus_solo_writer": round(
            statistics.mean(r["scores"][DIRECT] - r["scores"][SOLO] for r in tasks), 3
        ),
        "common_candidate_tokens": sum(r["tokens"]["candidates"] for r in tasks),
        "claude_candidate_tokens": sum(r["tokens"]["claude_candidate"] for r in tasks),
        "solo_writer_tokens": sum(r["tokens"]["solo_writer"] for r in tasks),
        "council_minus_direct": round(statistics.mean(deltas), 3),
        "council_wins_ties_losses": [
            sum(x > 0 for x in deltas),
            sum(x == 0 for x in deltas),
            sum(x < 0 for x in deltas),
        ],
        "post_candidate_tokens": {
            k: sum(r["tokens"][k] for r in tasks)
            for k in ("analyst", "council_writer", "direct_writer")
        },
    }


def study(path):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != ARCHIVE_SHA:
            raise ValueError("incorrect source archive")
    with tarfile.open(path, "r:gz") as archive:

        def csv_rows(name):
            with io.TextIOWrapper(
                archive.extractfile("anc/" + name), encoding="utf-8", newline=""
            ) as f:
                return list(csv.DictReader(f))

        tasks = keyed(
            [
                r
                for r in csv_rows("data/task_manifest.csv")
                if r["domain"] == "Shopping/Product Comparison"
            ],
            lambda r: r["local_id"],
        )
        if len(tasks) != 16 or not PANEL <= tasks.keys():
            raise ValueError("unexpected shopping panel")
        core = keyed(
            [r for r in csv_rows("data_v3/stage3_scores.csv") if r["task_id"] in tasks],
            lambda r: (r["task_id"], r["arm"]),
        )
        supplement = csv_rows("data_supplement/analysis/scores.csv")
        secondary = {}
        extra = keyed(
            [
                r
                for r in supplement
                if r["task_id"] in tasks and r["judge_id"] == "primary"
            ],
            lambda r: (r["task_id"], r["arm"]),
        )
        record = verified_decoder(archive)
        rows = []
        panel_cells = [
            Counter({"criteria": 0, COUNCIL: 0, DIRECT: 0, SOLO: 0}) for _ in range(4)
        ]
        by_task = {}
        for tid, t in sorted(tasks.items()):
            arms = {m: core[tid, m] for m in (*POOL, COUNCIL)}
            if any(
                r["official_uuid"] != t["official_uuid"]
                or r["domain"] != t["domain"]
                or r["run"] != "1"
                for r in arms.values()
            ):
                raise ValueError("different task or run")
            candidates = [record(arms[m]["source_answer_record"]) for m in POOL]
            if [x["response_model"] for x in candidates] != list(POOL):
                raise ValueError("individual returned model differs")
            writer = record(arms[COUNCIL]["source_answer_record"])
            (analyst_path,) = writer["input_stage_records"]
            analyst = record(analyst_path)
            d = extra[tid, "D"]
            c = extra[tid, "C"]
            direct = record(d["answer_file"])
            g = extra[tid, "G"]
            solo = record(g["answer_file"])
            solo_messages = solo["request"].get(
                "input", solo["request"].get("messages")
            )
            if (
                solo_messages != [{"role": "user", "content": t["problem_text"]}]
                or solo["task_id"] != tid
                or g["returned_model"] != solo["response_model"]
            ):
                raise ValueError("invalid no-draft writer control")
            for x in [*candidates, writer, analyst, direct]:
                if x["task_id"] != tid:
                    raise ValueError("generation task mismatch")
            if c["answer_file"] != arms[COUNCIL]["source_answer_record"] or float(
                c["score"]
            ) != float(arms[COUNCIL]["score"]):
                raise ValueError("council grade mismatch between source files")
            council_input, direct_input, analyst_input = (
                message_data(x) for x in (writer, direct, analyst)
            )
            if (
                analyst_input != direct_input
                or direct_input["task"] != t["problem_text"]
                or [p["answer"] for p in direct_input["candidates"]]
                != [x["answer"] for x in candidates]
            ):
                raise ValueError(
                    "the workflows did not receive identical original answers"
                )
            if council_input != {
                "task": t["problem_text"],
                "analyst_state": analyst["answer"],
            }:
                raise ValueError("council writer input differs from retained state")
            if (
                c["returned_model"] != writer["response_model"]
                or d["returned_model"] != direct["response_model"]
            ):
                raise ValueError("reported and returned writer identities differ")
            whole = {m: float(r["score"]) for m, r in arms.items()} | {
                DIRECT: float(d["score"]),
                SOLO: float(g["score"]),
            }
            rows.append(
                {
                    "id": tid,
                    "scores": whole,
                    "solo_label": solo["response_model"],
                    "writer_labels": [
                        writer["response_model"],
                        direct["response_model"],
                    ],
                    "tokens": {
                        "candidates": sum(total_tokens(x) for x in candidates),
                        "claude_candidate": total_tokens(
                            candidates[POOL.index("claude-opus-5")]
                        ),
                    }
                    | {
                        k: x["usage"]["total_tokens"]
                        for k, x in (
                            ("analyst", analyst),
                            ("council_writer", writer),
                            ("direct_writer", direct),
                            ("solo_writer", solo),
                        )
                    },
                }
            )
            other_judge = keyed(
                [
                    r
                    for r in supplement
                    if r["task_id"] == tid and r["judge_id"] == "secondary"
                ],
                lambda r: r["arm"],
            )
            if other_judge:
                if set(other_judge) != set("CDGL"):
                    raise ValueError("partial secondary judge panel")
                scores_by_arm = {}
                for label, r in other_judge.items():
                    primary = extra[tid, label]
                    j = record(f"data_supplement/secondary/{label}/{tid}.json")
                    if (
                        j["response_model"] != "glm-5.3-flash"
                        or j["task_id"] != tid
                        or primary["answer_file"] != r["answer_file"]
                        or j["source_answer_record"] != r["answer_file"]
                    ):
                        raise ValueError(
                            "secondary judge evaluated a different answer or task"
                        )
                    weights = {c["id"]: c["weight"] for c in j["criteria"]}
                    points = judgments(j, weights)
                    if (
                        abs(signed_score(weights, points) - float(r["score"]))
                        > 0.050001
                    ):
                        raise ValueError("secondary judgment disagrees with summary")
                    scores_by_arm[label] = {
                        "primary": float(primary["score"]),
                        "secondary": float(r["score"]),
                    }
                secondary[tid] = scores_by_arm
            if tid not in PANEL:
                continue
            judges = {m: record(r["judgment_record"]) for m, r in arms.items()}
            judges[DIRECT] = record(f"data_supplement/primary/D/{tid}.json")
            judges[SOLO] = record(f"data_supplement/primary/G/{tid}.json")
            answer_sources = {m: r["source_answer_record"] for m, r in arms.items()} | {
                DIRECT: d["answer_file"],
                SOLO: g["answer_file"],
            }
            answers = dict(zip(POOL, candidates, strict=True)) | {
                COUNCIL: writer,
                DIRECT: direct,
                SOLO: solo,
            }
            weights = {r["id"]: r["weight"] for r in judges[COUNCIL]["criteria"]}
            scores = {}
            for m, j in judges.items():
                if j["task_id"] != tid or j["response_model"] != "deepseek-flash":
                    raise ValueError("different primary judge or task")
                expected_path = answer_sources[m]
                if (
                    j["source_answer_record"] != expected_path
                    or {r["id"]: r["weight"] for r in j["criteria"]} != weights
                ):
                    raise ValueError("incompatible rubric or answer source")
                user_messages = [
                    message
                    for message in j["request"]["messages"]
                    if message["role"] == "user"
                ]
                if len(user_messages) != 1:
                    raise ValueError("ambiguous grading input")
                grading = json.loads(user_messages[0]["content"])
                target = answers[m]
                if (
                    grading["answer"] != target["answer"]
                    or grading["task"] != t["problem_text"]
                    or grading["criteria"] != j["criteria"]
                ):
                    raise ValueError(
                        "graded answer, question or criterion text differs"
                    )
                scores[m] = judgments(j, weights)
                score = signed_score(weights, scores[m])
                if abs(score - whole[m]) > 0.050001:
                    raise ValueError(
                        f"criterion scores do not reproduce signed score: {tid} {m}"
                    )
            cells = coverage(weights, scores)
            for dest, cell in zip(panel_cells, cells, strict=True):
                dest.update(cell)
            by_task[tid] = cells
    return {
        "whole_product_panel": summarize(rows),
        "same_returned_writer": summarize(
            [r for r in rows if len(set(r["writer_labels"])) == 1]
        ),
        "all_three_writer_labels_match": summarize(
            [r for r in rows if len({*r["writer_labels"], r["solo_label"]}) == 1]
        ),
        "direct_and_solo_labels_match": summarize(
            [r for r in rows if r["writer_labels"][1] == r["solo_label"]]
        ),
        "different_returned_writer": summarize(
            [r for r in rows if len(set(r["writer_labels"])) != 1]
        ),
        "positive_criterion_counts_by_number_of_supporting_candidates": panel_cells,
        "criterion_panel_by_task": by_task,
        "secondary_judge_by_task": secondary,
        "tasks": rows,
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("archive", type=Path)
    print(json.dumps(study(cli.parse_args().archive), indent=2))
