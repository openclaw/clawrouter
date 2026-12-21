"""Join the December seven-day probabilities and the base rates available at the forecast date."""
import argparse
import json
from pathlib import Path

from base_rates import DEC, MEDIUM, NOV_FILE, Q, R, RELEASES, rates
from replay import (ARCHIVE, CAL_FILE, DAY, HELD_DAY, aligned, archive_releases, as_of_training,
                    cohort, load_cohort, pinned, unique_rows)

SYSTEMS = {
    "gpt": ("OpenAI.OpenAI.gpt-6.1-sol", "03", "gpt-6.1-sol-standard-medium-web-search-zero-shot-with-freeze-values"),
    "claude": ("Anthropic.Anthropic.claude-opus-5-5", "03", "claude-opus-5-5-medium-web-search-128k-zero-shot-with-freeze-values"),
    "gemini": ("Google.Google DeepMind.gemini-4-neon", "01", "gemini-4-neon-high-web-search-64k-zero-shot-with-freeze-values"),
}


def system_rows(releases, selected):
    systems = {}
    for key, release in releases:
        if (release["model"] != SYSTEMS[key][2] or release["organization"] != "ForecastBench"
                or release["forecast_due_date"] != DEC or release["question_set"] != f"{DEC}-llm.json"
                or release["leaderboard_eligible"] is not True):
            raise ValueError("unexpected December forecasting system")
        systems[key] = unique_rows(release["forecasts"], selected)
    return systems


def inputs(cache, fetch=False):
    archive = pinned(cache, ARCHIVE, fetch)
    history = []
    for day, snapshot in [(DAY, CAL_FILE), (HELD_DAY, NOV_FILE)]:
        _, rows, _, _ = load_cohort(cache, archive, day, [7], fetch, variants=MEDIUM, files=RELEASES)
        release = json.loads(pinned(cache, snapshot, fetch, RELEASES).read_bytes())
        history.extend(as_of_training(rows, release, day))
    base = rates(history)
    questions, outcomes = [json.loads(pinned(cache, name, fetch, RELEASES).read_bytes()) for name in (Q, R)]
    if any(source["forecast_due_date"] != DEC for source in (questions, outcomes)):
        raise ValueError("source origin mismatch")
    selected = cohort(questions["questions"], DEC, [7])
    wanted = {}
    for model, (member, variant, _) in SYSTEMS.items():
        name = f"{DEC}.ForecastBench.{member}-run-variant-{variant}-zero-shot-with-freeze-values.json"
        wanted[f"forecastbench-processed-forecast-sets/{DEC}/{name}"] = model
    systems = system_rows(archive_releases(archive, wanted), selected)
    cases, dropped = aligned(selected, unique_rows(outcomes["resolutions"], selected), systems, DEC)
    return {"models": list(SYSTEMS), "settings": {k: s[2] for k, s in SYSTEMS.items()}, "history": len(history),
            "eligible": len(selected), "dropped": {why: n for (_, why), n in dropped.items()}, "rates": base,
            "rows": [{"target": y, "stratum": s, "baseRate": base[s], "answers": {m: str(v) for m, v in p.items()}}
                     for _, s, y, p in cases]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(inputs(args.cache, args.fetch)))
