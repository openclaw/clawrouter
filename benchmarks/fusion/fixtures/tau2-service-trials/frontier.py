"""Apply the frozen proposal policy to four recorded trials from each newer checkpoint."""
import argparse
from dataclasses import replace
import hashlib
from itertools import permutations
import json
from pathlib import Path

from service_archive import index_release
from study import evaluate

FILES = json.loads(Path(__file__).with_name("frontier-files.json").read_text())
CONDITIONS = {
    "qwen3.5-397b-a17b_enabled": ("openai/qwen3.5-397b", "unknown", {"temperature": 1.0, "top_p": 0.95}),
    "gpt-5.2_high": ("gpt-5.2", "7324fb57cb6819e77937c79964db916f5b068e31", {"reasoning_effort": "high"}),
    "claude-opus-4-5_high": ("anthropic/claude-opus-4-5-20251101", "7324fb57cb6819e77937c79964db916f5b068e31",
                             {"reasoning_effort": "high"}),
}


def load_frontier(cache, domain):
    reference = None
    panel = {}
    for model, (model_id, commit, settings) in CONDITIONS.items():
        name = f"{model}_{domain}_gpt-5.2_4trials.json"
        raw = (cache / name).read_bytes()
        meta = FILES[name]
        if len(raw) != meta["bytes"] or hashlib.sha256(raw).hexdigest() != meta["sha256"]:
            raise ValueError("pinned trajectory content differs")
        release = json.loads(raw)
        info = dict(release["info"])
        agent = info.pop("agent_info")
        if (info.pop("git_commit") != commit or agent["llm"] != model_id or agent["implementation"] != "llm_agent"
                or any(agent["llm_args"].get(k) != v for k, v in settings.items())
                or info["num_trials"] != 4 or info["environment_info"]["domain_name"] != domain
                or info["user_info"]["llm"] != "gpt-5.2" or info["seed"] != 300):
            raise ValueError("unexpected frontier conditions")
        tasks, records, seeds = index_release(release, domain)
        if len(tasks) != {"airline": 50, "retail": 114}[domain]:
            raise ValueError("incomplete task set")
        context = (info, tasks, seeds)
        if reference is not None and context != reference:
            raise ValueError("task definitions, user, policy, limits or trial seeds differ")
        reference = context
        if model.startswith("qwen"):
            if any(t.agent_cost != 0 for t in records.values()):
                raise ValueError("Qwen cost attribution has changed")
            records = {key: replace(t, agent_cost=None) for key, t in records.items()}
        panel[model] = records
    return panel


def report(cache):
    result = {}
    for domain in ("retail", "airline"):
        panel = load_frontier(cache, domain)
        result[domain] = {"four_rotations": evaluate(domain, panel),
                          "all_distinct_assignments": evaluate(domain, panel, tuple(permutations(range(4), 3)))}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(report(parser.parse_args().cache), indent=2))
