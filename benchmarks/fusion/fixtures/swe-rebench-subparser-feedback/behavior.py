"""Observe the parsed values, instantiated values and their locations for ActionParser groups."""

from contextlib import chdir
import json
from tempfile import TemporaryDirectory
from pathlib import Path

from jsonargparse import ActionParser, ArgumentParser, Namespace


class Blur:
    def __init__(self, blur_limit: tuple[int, int] | int = (3, 7), p: float = 0.0):
        self.blur_limit = blur_limit
        self.p = p


def describe(value):
    if value is None:
        return None
    bounds = getattr(value, "blur_limit", None)
    return {"type": type(value).__name__, "p": getattr(value, "p", None),
            "blur_limit": list(bounds) if isinstance(bounds, (tuple, list)) else bounds}


def build_case(layout, transport, p, bounds):
    config_file = Path("case.yaml")
    parser = ArgumentParser(default_config_files=[str(config_file)] if transport == "root-file" else [])
    paths = {"public": ["augmentations.pixel.blur"], "deep": ["pipeline.stage.pixel.blur"],
             "siblings": ["left.pixel.blur", "right.pixel.blur"], "root-and-child": ["pixel.blur", "child.pixel.blur"]}[layout]
    inputs = {}
    expected = {}
    for index, path in enumerate(paths):
        bits = path.split(".")
        target = parser
        links = []
        for prefix in bits[:-2]:
            child = ArgumentParser()
            links.append((target, prefix, child))
            target = child
        target.add_class_arguments(Blur, "pixel.blur")
        for parent, prefix, child in reversed(links):
            parent.add_argument("--" + prefix, action=ActionParser(parser=child))
        fields = {"p": p if index == 0 else p / 2, "blur_limit": [i + index for i in bounds]}
        value = inputs
        for bit in bits[:-1]:
            value = value.setdefault(bit, {})
        value[bits[-1]] = fields
        expected[path] = fields
    # JSON is valid YAML. Use the root file to exercise default_config_files.
    config_file.write_text(json.dumps(inputs))
    cfg = parser.parse_args([]) if transport == "root-file" else parser.parse_object(inputs)
    parsed = {path: describe(cfg.get(path)) for path in paths}
    built = parser.instantiate_classes(cfg)
    instances = {path: describe(built.get(path)) for path in paths}
    top_level = sorted(built.as_dict())
    passed = all(parsed[k] == {"type": Namespace.__name__, **v}
                 and instances[k] == {"type": Blur.__name__, **v} for k, v in expected.items())
    return {"passed": passed and top_level == sorted(inputs), "input": expected, "parsed": parsed,
            "instances": instances, "top_level": top_level}


def observe(layout, transport, p, bounds):
    try:
        return build_case(layout, transport, p, bounds)
    except (AttributeError, KeyError, ValueError, TypeError, SystemExit) as exc:
        return {"passed": False, "error": type(exc).__name__}


def run(suite):
    if suite == "public":
        return observe("public", "root-file", 1.0, [3, 7])
    if suite != "grid":
        raise ValueError("unknown suite")
    return {f"{layout}/{transport}/{idx}": observe(layout, transport, p, bounds)
            for layout in ("deep", "siblings", "root-and-child")
            for transport in ("root-file", "object")
            for idx, (p, bounds) in enumerate([(0.4, [5, 9]), (0.8, [7, 13])])}


if __name__ == "__main__":
    import sys
    with TemporaryDirectory() as sandbox, chdir(sandbox):
        print(json.dumps(run(sys.argv[1]), sort_keys=True))
