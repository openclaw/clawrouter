"""Post hoc parser/dump/instantiate checks on a second tagged schema in this issue."""

import json
from typing import Annotated, Literal, Union

from jsonargparse import ArgumentParser, Namespace
from pydantic import BaseModel, Field


class Record(BaseModel):
    kind: Literal["row", "csv"] = "row"
    count: int = 1


class Bundle(BaseModel):
    kind: Literal["zip"] = "zip"
    level: int = 1


def run_case(parser, cls, tag, field, form):
    expected = {"kind": tag, field: 7}
    flags = ["--job.kind", tag, "--job." + field, "7"]
    if form == "value-first":
        flags = flags[2:] + flags[:2]
    elif form == "json":
        flags = ["--job", json.dumps(expected)]
    try:
        cfg = parser.parse_args(flags)
        if cfg.job != Namespace(**expected):
            return "parse-value"
        encoded = parser.dump(cfg, format="json")
        if json.loads(encoded) != {"job": expected}:
            return "dump-value"
        instance = parser.instantiate_classes(parser.parse_string(encoded)).job
        return "passed" if type(instance) is cls and instance.model_dump() == expected else "instantiate-value"
    except (SystemExit, TypeError, ValueError, AttributeError) as exc:
        return type(exc).__name__


def main():
    results = {}
    for syntax, union in [("typing", Union[Record, Bundle]), ("operator", Record | Bundle)]:
        parser = ArgumentParser()
        parser.add_argument("--job", type=Annotated[union, Field(discriminator="kind")])
        for cls, tag, field in [(Record, "row", "count"), (Record, "csv", "count"), (Bundle, "zip", "level")]:
            for form in ("json", "tag-first", "value-first"):
                results[f"{syntax}/{tag}/{form}"] = run_case(parser, cls, tag, field, form)
    print(json.dumps(results))


if __name__ == "__main__":
    main()
