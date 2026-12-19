"""Replay the initial blinded selection and score the separately registered repair comparison."""

import hashlib
import itertools
import json
from pathlib import Path

from output_probe import FIXED_CRITIC, HIDDEN, PUBLIC

HERE = Path(__file__).resolve().parent
PROGRAMS = ("parent", "direct", "fresh", "neutralrevision", "namerevision", "reference")
CALLS = ("direct", "fresh", "critic", "peer", "neutralrevision", "namerevision")


def behavior_suites():
    seeds = ("empty", "tensor", "full", "dict", "pairs", "list")
    names = (
        "last_hidden_state",
        "pooler_output",
        "hidden_states",
        "attentions",
        "aux",
        "memo",
    )
    audit = [[s, []] for s in seeds] + [
        [s, [[op, k, 0]]]
        for s, op, k in itertools.product(seeds, ("attr", "item"), names)
    ]
    return {"public": PUBLIC, "hidden": HIDDEN, "fixed": FIXED_CRITIC, "audit": audit}


def compact(observations):
    result = {}
    for key, cases in behavior_suites().items():
        rows = observations[key]
        if [r["case"] for r in rows] != cases:
            raise ValueError(f"case order differs in {key}")
        bits = []
        for r in rows:
            ok = r["actual"] == r["expected"] and r["consistent_views"]
            if ok != r["passed"]:
                raise ValueError(f"inconsistent observation in {key}")
            bits.append("1" if ok else "0")
        result[key] = "".join(bits)
    for key in ("names", "transfer"):
        result[key] = [r["result"] for r in observations[key]]
    return result


def read(root, name):
    return json.loads((root / name).read_bytes())


def replay(root=HERE):
    run = read(root, "run.json")
    calls = run["calls"]
    if tuple(c["arm"] for c in calls) != CALLS:
        raise ValueError("unexpected call roster")
    if (
        calls[0]["request_sha256"] != calls[1]["request_sha256"]
        or calls[2]["messages_sha256"] != calls[3]["messages_sha256"]
    ):
        raise ValueError("control messages differ")
    patches = read(root, "patches.json")
    obs = read(root, "observations.json")
    if set(patches) != set(PROGRAMS) or set(obs) != set(PROGRAMS):
        raise ValueError("incomplete program roster")
    for c in calls:
        if type(c["estimated_micros"]) is not int or c["estimated_micros"] < 0:
            raise ValueError("invalid estimated tariff")
        arm = c["arm"]
        if arm in ("critic", "peer"):
            if c["cases"] != [] or c["outcome"] != "no_cases":
                raise ValueError("capture expects two empty critic responses")
        elif hashlib.sha256(patches[arm].encode()).hexdigest() != c["patch_sha256"]:
            raise ValueError("patch digest differs")
    for suites in obs.values():
        for s, cases in behavior_suites().items():
            bits = suites[s]
            if len(bits) != len(cases) or set(bits) - {"0", "1"}:
                raise ValueError(f"incomplete {s} observations")
        if any(len(suites[k]) != 2 for k in ("names", "transfer")):
            raise ValueError("incomplete name diagnostics")
    witnesses = [
        i
        for i, (p, d) in enumerate(
            zip(obs["parent"]["fixed"], obs["direct"]["fixed"], strict=True)
        )
        if p == "1" and d == "0"
    ]
    if witnesses:
        raise ValueError("capture requires a revision for a fixed witness")
    eligible = [a for a in ("parent", "direct", "fresh") if obs[a]["public"][0] == "1"]
    selected = max(
        eligible, key=lambda a: obs[a]["public"].count("1"), default="parent"
    )
    if selected != run["selected"]:
        raise ValueError("recorded initial selection differs")
    labels = read(root, "upstream.json")["labels"]
    if len(labels) != 17 or sum(r["group"] == "fix" for r in labels.values()) != 1:
        raise ValueError("incomplete released roster")
    results = {}
    for a in PROGRAMS:
        if any(
            r.get(a) not in {"passed", "failed"}
            or r["group"] not in {"fix", "preserve"}
            for r in labels.values()
        ):
            raise ValueError("invalid released result")
        results[a] = {s: obs[a][s].count("1") for s in behavior_suites()}
        results[a].update({s: obs[a][s].count("pass") for s in ("names", "transfer")})
        results[a].update(
            {
                s: sum(r[a] == "passed" and r["group"] == s for r in labels.values())
                for s in ("fix", "preserve")
            }
        )
    return {
        "selected": selected,
        "fixed_witnesses": witnesses,
        "results": results,
        "initial_estimated_micros": sum(c["estimated_micros"] for c in calls[:4]),
        "follow_up_estimated_micros": sum(c["estimated_micros"] for c in calls[4:]),
    }


if __name__ == "__main__":
    print(json.dumps(replay(), indent=2))
