"""Choose between two independent suggestions using an unseen judge's full ballot."""
import argparse
from itertools import permutations
import json
import sys

from adjudicate import LETTERS, MODEL, generate, ollama, prepare

BALLOTS = tuple("".join(order) for order in permutations(LETTERS))
SCHEMA = {"type": "object", "properties": {"fact": {"type": "string"},
          "ranking": {"type": "string", "enum": list(BALLOTS)}},
          "required": ["fact", "ranking"], "additionalProperties": False}
INSTRUCTION = (
    "Solve the multiple-choice question. Return one short distinguishing fact (at most one sentence) "
    "and rank all four option letters from most likely correct to least likely correct. "
    "The ranking is a four-letter string containing each letter exactly once."
)


def ballot(case, model=MODEL, send=ollama):
    messages, _ = prepare(case)
    messages[0] = {"role": "system", "content": INSTRUCTION}
    call, _ = generate(model, messages, send, SCHEMA, "ranking", BALLOTS)
    return call


def select(ranking, suggestions):
    if ranking is None:
        return suggestions[0]
    if ranking not in BALLOTS:
        raise ValueError("invalid ballot")
    return next(letter for letter in ranking if letter in suggestions)


def reversed_ballot(case, model=MODEL, send=ollama):
    """Reverse displayed options, then map the observed ranking back to original letters."""
    prepare(case)
    mapping = str.maketrans(LETTERS, LETTERS[::-1])
    changed = {**case, "options": case["options"][::-1],
               "suggestions": [v.translate(mapping) for v in case["suggestions"]]}
    call = ballot(changed, model, send)
    if call["ranking"] is not None:
        call["ranking"] = call["ranking"].translate(mapping)
    return call


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--reverse-options", action="store_true",
                        help="reverse the options shown to the judge and return original option letters")
    args = parser.parse_args()
    case = json.load(sys.stdin)
    call = reversed_ballot(case, args.model) if args.reverse_options else ballot(case, args.model)
    print(json.dumps({"answer": select(call["ranking"], case["suggestions"]), "call": call}))
