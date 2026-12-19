"""Score Astropy's active separability_matrix against parallel-composition cases."""

import argparse
import json
from functools import lru_cache
from itertools import product
from pathlib import Path
from runpy import run_path

import numpy as np
from astropy.modeling import models
from astropy.modeling.separable import separability_matrix


LEAVES = {
    "linear": (models.Linear1D, [[1]]),
    "tan": (models.Pix2Sky_TAN, [[1, 1], [1, 1]]),
    "swap": (lambda: models.Mapping((1, 0)), [[0, 1], [1, 0]]),
    "duplicate": (lambda: models.Mapping((0, 0)), [[1], [1]]),
}
LINEARS = ("linear", "linear")
GATES = {
    "reporter": ("tan", LINEARS),
    "two_linear": LINEARS,
    "left_nested": (("tan", "linear"), "linear"),
}


@lru_cache(maxsize=None)
def trees(size):
    if size == 1:
        return tuple(LEAVES)
    return tuple(
        tree
        for left_size in range(1, size)
        for tree in product(trees(left_size), trees(size - left_size))
    )


def make_case(tree, linear_slopes):
    if isinstance(tree, str):
        build, matrix = LEAVES[tree]
        model = build(next(linear_slopes)) if tree == "linear" else build()
        return model, np.array(matrix, dtype=bool)
    left, a = make_case(tree[0], linear_slopes)
    right, b = make_case(tree[1], linear_slopes)
    rows, cols = a.shape
    expected = np.zeros((rows + b.shape[0], cols + b.shape[1]), dtype=bool)
    expected[:rows, :cols] = a
    expected[rows:, cols:] = b
    return left & right, expected


def check(tree, measure):
    model, expected = make_case(tree, iter((10, 5, 10, 5)))
    observed = measure(model)
    return observed.dtype == np.bool_ and np.array_equal(observed, expected)


def score(suite, measure):
    if suite == "gates":
        return {name: bool(check(tree, measure)) for name, tree in GATES.items()}
    rows = {}
    for size in range(1, 5):
        cases = [tree for tree in trees(size) if tree not in GATES.values()]
        rows[size] = {
            "passed": sum(bool(check(tree, measure)) for tree in cases),
            "total": len(cases),
        }
    return rows


def load_measure(source):
    if source.suffix != ".py" or not source.is_file():
        raise ValueError(f"expected a Python source file: {source}")
    module = run_path(str(source), run_name="astropy.modeling._candidate_separable")
    return module["separability_matrix"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", choices=["gates", "holdout"])
    parser.add_argument("--source", type=Path, help="trusted candidate separable.py")
    args = parser.parse_args()
    measure = load_measure(args.source) if args.source else separability_matrix
    print(json.dumps(score(args.suite, measure)))
