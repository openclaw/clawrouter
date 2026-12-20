"""Cache native benchmark generations against their complete request and model build."""
import hashlib
import json
import time
from urllib.request import urlopen

from claim_review import LLAMA, QWEN, compact, invoke, parsed

MANIFESTS = {LLAMA: "a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa",
             QWEN: "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074"}


def verify_installed(model):
    with urlopen("http://127.0.0.1:11434/api/tags", timeout=10) as response:
        tags = {r["name"]: r["digest"] for r in json.load(response)["models"]}
    if tags.get(model) != MANIFESTS[model]:
        raise ValueError("local model digest differs from the frozen benchmark: " + model)


def native_generation(body, cache, allow_inference):
    key = hashlib.sha256(compact(body).encode()).hexdigest()
    dest = cache / (key + ".json")
    if not dest.exists():
        if not allow_inference:
            raise ValueError("missing native receipt for " + key)
        verify_installed(body["model"])
        start = time.monotonic()
        response = invoke(body)
        parsed(response, body["model"])
        wall = time.monotonic() - start
        verify_installed(body["model"])
        record = {"key": key, "native": response, "wall": wall, "manifest": MANIFESTS[body["model"]]}
        temp = dest.with_suffix(".partial")
        temp.write_text(compact(record))
        temp.replace(dest)
    receipt = json.loads(dest.read_bytes())
    if receipt["key"] != key or receipt.get("manifest") != MANIFESTS[body["model"]]:
        raise ValueError("receipt does not match the request and pinned model digest")
    response = receipt["native"]
    value = parsed(response, body["model"])
    return value, {"request": key, "input": response["prompt_eval_count"],
                   "output": response["eval_count"], "native_ns": response["total_duration"]}
