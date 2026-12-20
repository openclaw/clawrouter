"""List the two translation systems to review, or choose one for the rest of a document."""
import argparse
import json
import math
from pathlib import Path


def choose(ranking, priors, scores, size):
    candidates = ranking[:size]
    return max(candidates, key=lambda model: priors[model] + scores[model])


def route(priors, direction, scores=None):
    expected = priors["directions"].get(direction, priors["global"])
    ranked = sorted(priors["rank"], key=expected.get, reverse=True)
    pair = ranked[:2]
    if scores is None:
        return {"review": pair, "default": pair[0]}
    if (not isinstance(scores, dict) or set(scores) != set(pair)
            or any(type(v) not in (int, float) or not 0 <= v <= 100 or not math.isfinite(v)
                   for v in scores.values())):
        raise ValueError("provide a 0–100 opening score for each of the two named systems")
    return {"model": choose(ranked, expected, scores, 2)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("direction")
    parser.add_argument("--scores", type=json.loads, help="JSON object mapping both system names to opening ratings")
    args = parser.parse_args()
    priors = json.loads(Path(__file__).with_name("prefix-priors.json").read_text())
    try:
        result = route(priors, args.direction, args.scores)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result))
