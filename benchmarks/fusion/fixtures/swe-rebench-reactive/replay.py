"""Replay the static gate and a separately labeled retrospective async gate."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SYNC_LENGTHS = {"one": 1, "four": 1, "return": 3, "reverse": 2, "two": 3}
ASYNC_CASES = {style + "/" + scenario for style in ("callable", "pipe") for scenario in ("late", "overlap")}


def sync_cases(observations):
    if observations.keys() != SYNC_LENGTHS.keys():
        raise ValueError("incomplete sync cases")
    passed = {}
    for name, records in observations.items():
        if len(records) != SYNC_LENGTHS[name]:
            raise ValueError(f"incomplete updates for {name}")
        passed[name] = all(
            r["dispatchCalls"] == 1 and r["warmReadCalls"] == 0 and
            r["correctInputs"] and r["correctValues"] and r["correctEvents"] and
            (name != "two" or r["independent"])
            for r in records
        )
    return passed


def async_cases(observations):
    if set(observations) != ASYNC_CASES:
        raise ValueError("incomplete async cases")
    results = {}
    for name, record in observations.items():
        late = name.endswith("/late")
        released = 2 if late else 7
        current = [12, 6, 4, 98] if late else [17, 21, 49, 93]
        finished = record["completedBeforeReads"]
        if len(finished) != 4 or any(released not in events for events in finished):
            raise ValueError(f"producer completion unverified for {name}")
        values = (record["readsBeforeReleaseOrChange"] == [current] * 4 and
                  record["finalValues"] == record["stableValues"] == [17, 21, 49, 93])
        results[name] = {"correct": values, "shared": record["starts"] == [2, 7]}
    return results


def replay(study, observations):
    archives = set(study["archived"])
    sources = archives | {"parent", "reference"}
    targets, controls = set(study["target"]), set(study["preservation"])
    if (len(targets), len(controls)) != (2, 94) or targets & controls or set(study["failed"]) != sources:
        raise ValueError("incomplete registered grades")
    results = {}
    for source in sources:
        failed = set(study["failed"][source])
        if not failed <= targets | controls:
            raise ValueError("unrecognized registered node")
        results[source] = {"targets": len(targets - failed), "preservation": len(controls - failed)}
    for name, grade in (("sync", sync_cases), ("async", async_cases)):
        assigned = set()
        for group in observations[name]:
            cases = grade(group["observations"])
            for source in group["sources"]:
                if source in assigned or source not in sources:
                    raise ValueError(f"invalid {name} assignment for {source}")
                assigned.add(source)
                results[source][name] = cases
        if assigned != sources:
            raise ValueError(f"incomplete {name} observations")

    frozen = {n: results[n]["sync"]["one"] and results[n]["sync"]["four"] for n in archives}
    post_grade = {n: frozen[n] and all(results[n]["async"]["pipe/late"].values()) for n in archives}
    choices = []
    for family, peer_family in (("O", "S"), ("S", "O")):
        for index in range(5):
            primary = family + str(index)
            for policy, next_family in (("same", family), ("mixed", peer_family)):
                peer = next_family + str((index + 1) % 5)
                for label, accepted in (("frozen", frozen), ("postGrade", post_grade)):
                    selected = peer if not accepted[primary] and accepted[peer] else primary
                    choices.append({"gate": label, "primary": primary, "policy": policy, "selected": selected})
    return {"sources": dict(sorted(results.items())), "choices": choices}


if __name__ == "__main__":
    print(json.dumps(replay(json.loads((ROOT / "study.json").read_bytes()),
                            json.loads((ROOT / "observations.json").read_bytes())), indent=2))
