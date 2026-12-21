"""Project action digests and separate usage data for the callback-order replay."""
import argparse
import json
from pathlib import Path
from statistics import mean

from frontier import load_frontier
from service_archive import load_domain
from study import CYCLIC, is_calibration


def project(domain, panel):
    models = list(panel)
    tasks = sorted({task for task, _ in panel[models[0]]})
    fit = [task for task in tasks if is_calibration(domain, task)]
    order = sorted(models, key=lambda m: mean(panel[m][t, i].reward for t in fit for i in range(4)), reverse=True)
    parts = {"calibration": [], "held": []}
    for task in tasks:
        dest = parts["calibration" if is_calibration(domain, task) else "held"]
        for indices in CYCLIC:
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
    cache = parser.parse_args().cache
    print(json.dumps({release: {domain: project(domain, load(cache, domain)) for domain in ["retail", "airline"]}
                      for release, load in [("paper", load_domain), ("frontier", load_frontier)]}))
