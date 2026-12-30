"""Compare the deterministic filter with jmespath.py using native jq on JSON streams."""

import json
import random
import subprocess
import unittest

import jmespath

from corpus import encode
from field_lookup import projection_filter


def nested(keys, value):
    for key in reversed(keys):
        value = {key: value}
    return value


def documents(rng, source, target):
    def value(depth):
        scalar = rng.choice([None, False, True, 0, 1, "", "q"])
        if not depth:
            return scalar
        return rng.choice(
            [
                scalar,
                [value(depth - 1) for _ in range(rng.randrange(4))],
                {"end": value(depth - 1)},
            ]
        )

    yield from (None, False, {}, [], [{}])
    for _ in range(40):
        yield nested(source, value(3))
    for _ in range(128):
        members = [
            nested(target, value(2)),
            None,
            value(3),
            nested(target, False),
            nested(target, 0),
            [[nested(target, "deep")]],
        ]
        rng.shuffle(members)
        yield nested(source, [members[:2], *members[2:]])


class ProjectionOracleTests(unittest.TestCase):
    def test_flatten_and_traverse_preserves_json_values(self):
        rng = random.Random(113)
        for source, target in [
            (["rows"], ["end"]),
            (["a.b", "x"], ["nested", "end"]),
            ([r"\(1)"], [".", 'é"\\key']),
            (["rows"], ["rows"]),
        ]:
            expression = (
                ".".join(map(json.dumps, source))
                + "[]."
                + ".".join(map(json.dumps, target))
            )
            with self.subTest(expression=expression):
                reference = jmespath.compile(expression)
                code = projection_filter(reference.parsed)
                inputs = list(documents(rng, source, target))
                actual = subprocess.run(
                    ["jq", "-cM", "--", code],
                    input="".join(json.dumps(doc) + "\n" for doc in inputs),
                    text=True,
                    capture_output=True,
                    timeout=10,
                    check=True,
                ).stdout.splitlines()
                self.assertEqual(
                    [encode(json.loads(line)) for line in actual],
                    [encode(reference.search(doc)) for doc in inputs],
                )


if __name__ == "__main__":
    unittest.main()
