"""Select repairs using public observations and replay the separate official grades."""

import json
from collections import Counter
from pathlib import Path

POLICIES = ("headline", "downstream")


def score(observation, policy):
    if policy == "headline":
        return int(observation["headline"])
    if policy != "downstream":
        raise ValueError(f"unknown policy {policy}")
    return sum(observation["targets"].values())


def select(primary, peer, policy):
    if primary is None or peer is None:
        return False
    if type(primary["headline"]) is not bool or type(peer["headline"]) is not bool:
        raise ValueError("expected boolean headline observations")
    for group in ("controls", "targets"):
        if not primary[group] or primary[group].keys() != peer[group].keys():
            raise ValueError(f"incomparable {group} observations")
        if any(
            type(v) is not bool for row in (primary, peer) for v in row[group].values()
        ):
            raise ValueError(f"invalid {group} result")
    return all(peer["controls"].values()) and score(peer, policy) > score(
        primary, policy
    )


def pairings(attempts):
    if set(attempts) != {model + str(i) for model in ("O", "S") for i in range(5)}:
        raise ValueError("expected all five indexed draws per model")
    for i in range(5):
        for model in ("S", "O"):
            yield "O" + str(i), model + str((i + 1) % 5)


def decisions(observations):
    return {
        f"{a}/{b}": {
            policy: select(observations[a], observations[b], policy)
            for policy in POLICIES
        }
        for a, b in pairings(observations)
    }


def summarize(choices, grades, first_only=False):
    panels = {model: {policy: Counter() for policy in POLICIES} for model in ("S", "O")}
    for issue, pairs in choices.items():
        for pair, switches in pairs.items():
            a, b = pair.split("/")
            if first_only and a != "O0":
                continue
            primary, peer = grades[issue][a], grades[issue][b]
            if type(primary) is not bool or type(peer) is not bool:
                raise ValueError("official grades must be boolean")
            for policy, switch in switches.items():
                selected = peer if switch else primary
                panels[b[0]][policy].update(
                    pairs=1,
                    primary=primary,
                    peer=peer,
                    selected=selected,
                    either=primary or peer,
                    switches=switch,
                    rescues=selected and not primary,
                    regressions=primary and not selected,
                )
    return panels


def main():
    root = Path(__file__).resolve().parent
    observed = json.loads((root / "observations.json").read_text())
    choices = {
        issue: decisions(
            {a: observed["values"][r["observation"]] for a, r in tries.items()}
        )
        for issue, tries in observed["attempts"].items()
    }
    grades = json.loads((root / "grades.json").read_text())
    print(
        json.dumps(
            {
                "first_draw": summarize(choices, grades, first_only=True),
                "all_draws": summarize(choices, grades),
                "by_issue": {
                    i: summarize({i: pairs}, grades) for i, pairs in choices.items()
                },
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
