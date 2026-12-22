"""Freeze service query examples from the AWS CLI filtering guide for external transfer."""

import argparse
import hashlib
import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

import jmespath

from corpus import cases, encode, manifest
from draws import wire

URL = "https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-filter.html"
FILE = "aws-cli-ec2-volume-examples.json"
SHA = "dfd3bc03dd2dd02725c112489021a537a185849bd141500722284bcf33692018"


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.values = []

    def handle_starttag(self, tag, attrs):
        if tag == "pre":
            self.inside = True
            self.values.append("")

    def handle_endtag(self, tag):
        if tag == "pre":
            self.inside = False

    def handle_data(self, value):
        if self.inside:
            self.values[-1] += value


def extract(blocks):
    prefix = "$ aws ec2 describe-volumes\n"
    doc = json.loads(next(b[len(prefix) :] for b in blocks if b.startswith(prefix)))
    matched = {}
    for block in blocks:
        match = re.fullmatch(
            r"\$ aws ec2 describe-volumes\s+\\\s+--query '([^'\n]+)'\s*\n(.+)",
            block,
            re.DOTALL,
        )
        if match is None:
            continue
        try:
            output = json.loads(match[2])
        except ValueError:
            continue
        expr = match[1]
        if encode(jmespath.search(expr, doc)) == encode(output):
            matched[expr] = output
    return wire({"input": doc, "examples": matched}).encode()


def prepare(cache, fetch=False):
    path = cache / FILE
    if fetch and not path.exists():
        page = Blocks()
        with urllib.request.urlopen(URL, timeout=20) as r:
            page.feed(r.read(2_000_000).decode())
        data = extract(page.values)
        if hashlib.sha256(data).hexdigest() != SHA:
            raise ValueError("published AWS examples changed")
        with path.open("xb") as f:
            f.write(data)
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SHA:
        raise ValueError("cached AWS example set differs")
    return json.loads(raw)


def aws_tasks(cache):
    material = prepare(cache)
    doc = material["input"]
    groups = [
        {"given": {"Volumes": vol}}
        for vol in ([], [{"Attachments": [], "Size": 0}], doc["Volumes"][-1:])
    ]
    rows = []
    for i, (query, expected) in enumerate(material["examples"].items(), start=1):
        public, held = cases(query, doc, groups)
        if (
            len(public) != 4
            or not held
            or encode(public[0]["expected"]) != encode(expected)
        ):
            raise ValueError("missing or invalid AWS cases")
        rows.append(
            {
                "id": f"aws-{i}",
                "split": "aws",
                "expression": query,
                "public": public,
                "held": held,
            }
        )
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    a = p.parse_args()
    prepare(a.cache, a.fetch)
    print(json.dumps(manifest(aws_tasks(a.cache)), indent=2))
