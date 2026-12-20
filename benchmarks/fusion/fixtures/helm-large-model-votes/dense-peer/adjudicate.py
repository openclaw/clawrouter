"""Compare independent and peer-informed reviews of a four-option disagreement."""
import argparse
import hashlib
import json
import sys
from urllib.request import Request, urlopen

LETTERS = "ABCD"
MODEL = "llama3.3:70b-instruct-q4_K_M"
SCHEMA = {
    "type": "object",
    "properties": {
        "fact": {"type": "string"},
        "answer": {"type": "string", "enum": list(LETTERS)},
    },
    "required": ["fact", "answer"],
    "additionalProperties": False,
}
SYSTEM = (
    "Solve the multiple-choice question. Return one short distinguishing fact "
    "(at most one sentence) and the letter of the best option."
)
REVIEW = (
    "Check your first answer again. Look for a fact that distinguishes any competing options. "
    "You may keep or change your answer. All four options remain available."
)


def prepare(case, *, private_only=False):
    question, options = case["question"], case["options"]
    if not isinstance(question, str) or not question.strip():
        raise ValueError("expected a question")
    if not isinstance(options, list) or len(options) != 4 or not all(isinstance(v, str) and v.strip() for v in options):
        raise ValueError("expected four nonempty option strings")
    prompt = question + "\n" + "\n".join(f"{k}. {v}" for k, v in zip(LETTERS, options))
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
    if private_only:
        return messages, []
    suggestions = case.get("suggestions")
    if (not isinstance(suggestions, list) or len(suggestions) != 2
            or any(v not in tuple(LETTERS) for v in suggestions) or suggestions[0] == suggestions[1]):
        raise ValueError("expected two different A-D suggestions")
    return messages, sorted(suggestions)


def ollama(body):
    req = Request("http://127.0.0.1:11434/api/chat", data=json.dumps(body).encode(),
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=300) as response:
        return json.load(response)


def generate(model, messages, send, schema, field, allowed):
    body = {"model": model, "messages": messages, "stream": False, "format": schema, "keep_alive": "90s",
            "options": {"temperature": 0, "seed": 431, "num_predict": 128, "num_ctx": 4096}}
    response = send(body)
    if response.get("model") != model or response.get("error"):
        raise ValueError("unexpected native model or error")
    msg = response.get("message")
    content = msg.get("content") if isinstance(msg, dict) and msg.get("role") == "assistant" else None
    value = None
    if response.get("done") is True and response.get("done_reason") == "stop" and isinstance(content, str):
        try:
            parsed = json.loads(content)
        except ValueError:
            parsed = None
        if (isinstance(parsed, dict) and set(parsed) == {field, "fact"}
                and isinstance(parsed["fact"], str) and parsed["fact"].strip()
                and parsed[field] in allowed):
            value = parsed[field]
    call = {field: value, "finish": response.get("done_reason"),
            "input_tokens": response.get("prompt_eval_count"), "output_tokens": response.get("eval_count")}
    return call, content


def answer_call(model, messages, send):
    return generate(model, messages, send, SCHEMA, "answer", tuple(LETTERS))


def adjudicate(case, model=MODEL, control=False, send=ollama, *, private_only=False):
    if control and private_only:
        raise ValueError("select private-only review or both review arms")
    messages, suggestions = prepare(case, private_only=private_only)
    first, content = answer_call(model, messages, send)
    calls = {"first": first}
    if first["answer"] is not None:
        history = [*messages, {"role": "assistant", "content": content}]
        reviews = ["private"] if private_only else ["peer"]
        if control:
            reviews.append("private")
            if hashlib.sha256(messages[1]["content"].encode()).digest()[0] % 2:
                reviews.reverse()
        for arm in reviews:
            hint = (" Two independent answers suggested " + " and ".join(suggestions) + ".") if arm == "peer" else ""
            calls[arm], _ = answer_call(model, [*history, {"role": "user", "content": REVIEW + hint}], send)
    return calls


def choose_between(case, model=MODEL, send=ollama):
    """Single-call control: choose directly between two anonymous suggestions."""
    messages, suggestions = prepare(case)
    messages[0] = {"role": "system", "content": SYSTEM + " Choose between the two proposed answers: "
                   + " and ".join(suggestions) + "."}
    schema = {**SCHEMA, "properties": {**SCHEMA["properties"], "answer": {"type": "string", "enum": suggestions}}}
    call, _ = generate(model, messages, send, schema, "answer", suggestions)
    return call


def decision(calls, arm):
    """Preserve a valid first answer if the requested revision was incomplete."""
    if arm not in {"first", "peer", "private"}:
        raise ValueError("unknown arm")
    first = calls["first"]["answer"]
    if first is None:
        return None
    return calls[arm]["answer"] or first


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--private-review", action="store_true", help="review a first answer privately, without peer suggestions")
    modes.add_argument("--choose-between", action="store_true", help="use one call restricted to the two proposals")
    modes.add_argument("--private-control", action="store_true", help="also review the identical first answer without peer suggestions")
    args = parser.parse_args()
    case = json.load(sys.stdin)
    if args.choose_between:
        call = choose_between(case, args.model)
        print(json.dumps({"answer": call["answer"] or case["suggestions"][0], "call": call}))
    else:
        calls = adjudicate(case, args.model, args.private_control, private_only=args.private_review)
        arm = "private" if args.private_review else "peer"
        print(json.dumps({"answer": decision(calls, arm), "calls": calls}))
