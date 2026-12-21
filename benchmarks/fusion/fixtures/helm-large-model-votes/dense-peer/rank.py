"""Choose between two independent suggestions using an unseen judge's full ballot."""
import argparse
from itertools import permutations
import json
import re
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


POSITION_REFERENCE = re.compile(
    r"\b(?:all|none|both|either|neither|any|each)\s+(?:of\s+)?(?:the\s+)?(?:above|below|preceding|following)\b"
    r"|\b(?:option|answer|choice)s?\s+\(?[a-d]\)?\b"
    r"|\b(?:first|second|third|fourth|last|previous|next)(?:\s+(?:one|two|three|four|[1-4]))?\s+(?:answers?|choices?|options?)\b", re.IGNORECASE
)
OPTION_LETTERS = re.compile(
    r"(?<!\w)\([a-d]\)|^\s*[a-d]\s+only\b"
    r"|\b(?:both|neither|either)\s+[a-d]\s+(?:and|or|nor)\s+[a-d]\b"
    r"|\b[a-d]\s+(?:and|or|nor|through)\s+[a-d]\b"
    r"(?:\s+(?:only|are (?:correct|true|false|incorrect)))?[.!]?\s*$", re.IGNORECASE
)


def confirm_challenger(case, model=MODEL, send=ollama):
    prepare(case)
    incumbent = case["suggestions"][0]
    sensitive = case.get("position_dependent", False)
    if not isinstance(sensitive, bool):
        raise ValueError("position_dependent must be boolean")
    if (sensitive or any(POSITION_REFERENCE.search(text) for text in [case["question"], *case["options"]])
            or any(OPTION_LETTERS.search(text) for text in case["options"])):
        return {"answer": incumbent, "calls": [], "position_dependent": True}
    return confirm_rankings(case["suggestions"], ballot(case, model, send),
                            lambda: reversed_ballot(case, model, send))


def confirm_rankings(suggestions, first, reverse):
    incumbent, challenger = suggestions
    calls = [first]
    answer = incumbent
    if select(first["ranking"], suggestions) == challenger:
        second = reverse()
        calls.append(second)
        answer = select(second["ranking"], suggestions)
    return {"answer": answer, "calls": calls, "position_dependent": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--confirm-challenger", action="store_true",
                      help="require both option orders to replace the first suggestion")
    mode.add_argument("--reverse-options", action="store_true",
                        help="reverse the options shown to the judge and return original option letters")
    args = parser.parse_args()
    case = json.load(sys.stdin)
    if args.confirm_challenger:
        print(json.dumps(confirm_challenger(case, args.model)))
    else:
        call = reversed_ballot(case, args.model) if args.reverse_options else ballot(case, args.model)
        print(json.dumps({"answer": select(call["ranking"], case["suggestions"]), "call": call}))
