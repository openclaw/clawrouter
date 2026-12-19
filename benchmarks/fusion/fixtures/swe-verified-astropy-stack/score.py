"""Score Astropy's active separability_matrix against parallel-composition cases."""

import argparse
import json
from functools import lru_cache
from itertools import product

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


def check(tree):
    model, expected = make_case(tree, iter((10, 5, 10, 5)))
    observed = separability_matrix(model)
    return observed.dtype == np.bool_ and np.array_equal(observed, expected)


def score(suite):
    if suite == "gates":
        return {name: bool(check(tree)) for name, tree in GATES.items()}
    rows = {}
    for size in range(1, 5):
        cases = [tree for tree in trees(size) if tree not in GATES.values()]
        rows[size] = {"passed": sum(bool(check(tree)) for tree in cases), "total": len(cases)}
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", choices=["gates", "holdout"])
    print(json.dumps(score(parser.parse_args().suite)))
