"""Give both editors concrete public observations from each of three starting modules."""

import argparse
import base64
import json
from pathlib import Path

import drafts
from cases import BRIEFS, HERE, PROBES, execute, source

STARTS = ("parent", "llama", "qwen")


def wrapped(code):
    url = "data:text/javascript;base64," + base64.b64encode(code.encode()).decode()
    return f"const d = await import({json.dumps(url)});\n"


def starting_modules(cache):
    parent = source(cache, "ticks", "parent")
    archive = json.loads((HERE / "drafts.json").read_bytes())
    jobs = drafts.requests(cache)
    result = {"parent": parent}
    for family in drafts.FAMILIES:
        label = "ticks/first/" + family
        record = archive["records"][label]
        candidate = drafts.materialize(parent, record["patch"])
        if (
            candidate is None
            or record["request"] != drafts.key(jobs[label])
            or drafts.sha(candidate.encode()) != record["source_sha256"]
        ):
            raise ValueError("starting source differs")
        result[family] = candidate
    return result


def observations(code):
    probes = PROBES["ticks"]
    body = (
        wrapped(code)
        + """
import assert from 'node:assert/strict';
function display(v) {
  if (Array.isArray(v)) return v.map(display);
  if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v,-0)))
    return {number: Object.is(v,-0) ? '-0' : String(v)};
  return v === undefined ? {type:'undefined'} : v;
}
export default function(index){
  const pairs=[];
  function eq(actual,expected){
    let passes=true;
    try { assert.deepStrictEqual(actual,expected); } catch { passes=false; }
    pairs.push({actual:display(actual),expected:display(expected),passes});
  }
"""
    )
    body += "  const cases=[" + ",".join("()=>{" + p + "}" for p in probes) + "];\n"
    body += "  cases[index]();return pairs;\n}"
    values = execute(body, [[i] for i in range(len(probes))], "esm")
    if values is None:
        raise ValueError("public observation runner failed")
    return [{"probe": p, "observed": v} for p, v in zip(probes, values, strict=True)]


def requests_for(cache):
    jobs = {}
    for start, code in starting_modules(cache).items():
        evidence = observations(code)
        prompt = (
            f"Repair this JavaScript module. {BRIEFS['ticks']}\n{drafts.EDIT}\n"
            "d denotes the exports of the current module. These checks ran against this exact source. "
            "Use the observed values to diagnose the failure and retain behavior already passing.\n"
            + json.dumps(evidence, sort_keys=True, separators=(",", ":"))
            + "\n\nCurrent module:\n"
            + code
        )
        for family, model in drafts.FAMILIES.items():
            req = drafts.ask(model, [{"role": "user", "content": prompt}])
            del req["format"]
            req["options"].update(num_predict=2048, temperature=0.35, seed=113)
            jobs[f"ticks/{start}/{family}"] = req
    if len({drafts.key(r) for r in jobs.values()}) != 6:
        raise ValueError("expected six distinct editor requests")
    return jobs


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    archive = drafts.collect_requests(
        args.cache, args.mode, requests_for(args.cache), "tick-feedback.jsonl"
    )
    print(json.dumps(archive, sort_keys=True, indent=2))
