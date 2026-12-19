"""Reconcile metered calls and price the same token counts with a cold cache."""
import argparse
from collections import Counter
from decimal import Decimal
import hashlib
import json
from pathlib import Path


# Historical USD per million tokens, in order: fresh input, cache read, cache write, output.
RATES = {
    "mini": ("0.25", "0.025", "0.25", "2"),
    "opus": ("5", "0.5", "6.25", "25"),
    "gpt": ("1.75", "0.175", "1.75", "14"),
}
MICRO = Decimal("0.000001")


def tokens(usage, model):
    if model == "opus":
        total, output = usage["prompt_tokens"], usage["completion_tokens"]
        read, write = usage["cache_read_input_tokens"], usage["cache_creation_input_tokens"]
        details = usage["prompt_tokens_details"]
        if (read, write) != (details["cached_tokens"], details["cache_creation_tokens"]):
            raise ValueError("inconsistent cache counts")
    else:
        total, output = usage["input_tokens"], usage["output_tokens"]
        read = usage["input_tokens_details"]["cached_tokens"]
        write = 0  # These submissions have no separate OpenAI cache-creation tariff.
    if (any(type(n) is not int or n < 0 for n in (total, output, read, write))
            or read + write > total or total + output != usage["total_tokens"]):
        raise ValueError("invalid token counts")
    return total, read, write, output


def meter(trace, model):
    fresh_rate, read_rate, write_rate, output_rate = map(Decimal, RATES[model])
    summary = Counter()
    for message in trace["messages"]:
        extra = message.get("extra", {})
        if "cost" not in extra:
            continue
        usage = extra["response"]["usage"] if model == "opus" else message["usage"]
        total, read, write, output = tokens(usage, model)
        fresh = total - read - write
        metered = extra["cost"]
        priced = (fresh * fresh_rate + read * read_rate + write * write_rate + output * output_rate) * MICRO
        if abs(priced - metered) > MICRO:
            raise ValueError("call tariff differs from the archived charge")
        cold = (total * fresh_rate + output * output_rate) * MICRO
        summary.update({"calls": 1, "callsWithReads": int(read > 0), "inputTokens": total,
                        "cacheReads": read, "cacheWrites": write, "outputTokens": output,
                        "meteredUSD": metered, "coldInputUSDWithOutput": cold})
    stats = trace["info"]["model_stats"]
    if (summary["calls"] != stats["api_calls"] or not summary["calls"]
            or abs(summary["meteredUSD"] - stats["instance_cost"]) > MICRO):
        raise ValueError("trajectory call count or cost does not reconcile")
    return summary


def replay(folder):
    pins = json.loads(Path(__file__).with_name("trajectories.json").read_bytes())
    summary = {model: Counter() for model in RATES}
    for issue, models in pins.items():
        if models.keys() != RATES.keys():
            raise ValueError("incomplete model roster")
        for model, digest in models.items():
            raw = (folder / f"{issue}.{model}.json").read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError(f"incorrect trajectory for {issue} / {model}")
            trace = json.loads(raw, parse_float=Decimal)
            if trace["instance_id"] != issue:
                raise ValueError("incorrect issue")
            summary[model].update(meter(trace, model))
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    print(json.dumps(replay(parser.parse_args().folder), indent=2, default=str))
