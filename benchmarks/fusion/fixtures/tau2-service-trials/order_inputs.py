"""Project action digests and separate usage data for the callback-order replay."""
import argparse
import json
from itertools import permutations
from pathlib import Path
from statistics import mean

from frontier import load_frontier
from service_archive import load_domain
from study import CYCLIC, is_calibration


def project(domain, panel, repeated_model=None):
    models = list(panel)
    tasks = sorted({task for task, _ in panel[models[0]]})
    fit = [task for task in tasks if is_calibration(domain, task)]
    if repeated_model is None:
        order = sorted(models, key=lambda m: mean(panel[m][t, i].reward for t in fit for i in range(4)), reverse=True)
        triples = CYCLIC
    else:
        order = [repeated_model] * 3
        triples = tuple(permutations(range(4), 3))
    parts = {"calibration": [], "held": []}
    for task in tasks:
        dest = parts["calibration" if is_calibration(domain, task) else "held"]
        for indices in triples:
            draws = [panel[m][task, i] for m, i in zip(order, indices, strict=True)]
            first, peer, other = draws
            winner = peer if peer.proposal is not None and peer.proposal == other.proposal != first.proposal else first
            dest.append({"keys": [r.proposal for r in draws], "digests": [r.transcript_digest for r in draws],
                         "expectedDigest": winner.transcript_digest, "usage": [
                dict(input=t.input_tokens, output=t.output_tokens, turns=t.agent_turns,
                     agentCost=t.agent_cost, userCost=t.user_cost) for t in draws]})
    return {"models": order, **parts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--repeat-checkpoints", action="store_true",
                        help="use all 24 distinct assignments of trials within each individual checkpoint")
    args = parser.parse_args()
    output = {}
    for release, load in [("paper", load_domain), ("frontier", load_frontier)]:
        entries = {}
        for domain in ("retail", "airline"):
            panel = load(args.cache, domain)
            if args.repeat_checkpoints:
                for model in panel:
                    entries[f"{domain}/{model}"] = project(domain, panel, model)
            else:
                entries[domain] = project(domain, panel)
        output[release] = entries
    print(json.dumps(output))
