"""Verify four ID-only prompt collisions on the pinned local Ollama renderer."""

import copy
import hashlib
import json
from urllib.request import Request, urlopen

from replay import MODELS, read_pairs

MODEL = MODELS["large"]
DIGEST = "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074"
CASES = {"files-00", "zones-00", "dirs-00", "winter-00"}


def ollama(path, body=None):
    raw = None if body is None else json.dumps(body).encode()
    req = Request("http://127.0.0.1:11434/api/" + path, data=raw,
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=120) as response:
        return json.load(response)


def native(messages):
    converted = copy.deepcopy(messages)
    declaration = converted[1]
    declaration["content"] = declaration["content"] or ""
    names = {}
    for call in declaration["tool_calls"]:
        function = call["function"]
        function["arguments"] = json.loads(function["arguments"])
        names[call["id"]] = function["name"]
    for reply in converted[2:]:
        reply["tool_name"] = names[reply["tool_call_id"]]
    return converted


def render(messages):
    result = ollama("chat", {"model": MODEL, "stream": False, "messages": native(messages),
                             "_debug_render_only": True})
    prompt = result["_debug_info"]["rendered_template"]
    if not prompt or result.get("eval_count") or result.get("message", {}).get("content"):
        raise ValueError("expected a rendered prompt with no generation")
    return prompt.encode()


def main():
    if ollama("version")["version"] != "0.40.18":
        raise ValueError("this diagnostic requires Ollama 0.40.18")
    installed = {m["name"]: m["digest"] for m in ollama("tags")["models"]}
    if installed.get(MODEL) != DIGEST or ollama("show", {"model": MODEL})["renderer"] != "qwen3-coder":
        raise ValueError("expected the pinned 79.7B model and qwen3-coder renderer")
    for pair in read_pairs():
        if pair["pair"] not in CASES:
            continue
        messages = pair["messages"]
        swapped = copy.deepcopy(messages)
        a, b = swapped[2:]
        a["tool_call_id"], b["tool_call_id"] = b["tool_call_id"], a["tool_call_id"]
        base = render(messages)
        exchanged = render(swapped)
        reordered = render([*messages[:2], *reversed(messages[2:])])
        if base != exchanged or base == reordered:
            raise ValueError(f"unexpected renderer behavior for {pair['pair']}")
        print(pair["pair"], "same after ID swap, different after body reorder",
              hashlib.sha256(base).hexdigest())


if __name__ == "__main__":
    main()
