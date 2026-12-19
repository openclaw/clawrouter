"""Check the recorded grid against an actual xarray source checkout."""

import __future__
import argparse
import ast
import hashlib
from pathlib import Path
import runpy
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PARENT_SHA256 = "c9621152fd14996b0cd3405f142c2d1c17ea78dff999d63bf1e60748d18da375"


def original_polyval(parent, computation):
    text = (parent / "xarray/core/computation.py").read_bytes()
    if hashlib.sha256(text).hexdigest() != PARENT_SHA256:
        raise ValueError("expected the xarray 6599 parent computation module")
    # Keep the two originals in their own namespace so the reference uses its
    # original helper even if the candidate replaced the module-level function.
    functions = [
        node for node in ast.parse(text).body
        if isinstance(node, ast.FunctionDef)
        and node.name in {"polyval", "_ensure_numeric"}
        and not node.decorator_list
    ]
    scope = vars(computation).copy()
    tree = ast.Module(body=functions, type_ignores=[])
    exec(compile(tree, "<pinned parent>", "exec", flags=__future__.annotations.compiler_flag), scope)
    return scope["polyval"]


def cast(numbers, kind):
    if kind == "number":
        return numbers.astype("float64") / 2
    if kind == "duration":
        return numbers.astype("timedelta64[ns]")
    if kind == "date":
        return np.datetime64("1998-07-02", "ns") + numbers.astype("timedelta64[D]")
    raise ValueError(f"unknown value kind {kind}")


def make_inputs(xr, row):
    held_out = row["split"] == "holdout"
    dim = "observation" if held_out else "sample"
    values = np.array([-81, 17, 406] if held_out else [4, 9, 15])
    labels = np.array([10, 38, 113] if held_out else [1, 5, 8])
    coords = {} if row["index"] == "absent" else {dim: cast(labels, row["index"])}
    data = cast(values, row["values"])
    dims = (dim,)
    if row["rank"] == "matrix":
        data = np.stack([data, cast(values + 2, row["values"])])
        dims = ("replicate", dim)
        coords["replicate"] = ["left", "right"]
    name = dim if row["name"] == "dimension" else "measurement"
    a = xr.DataArray(data, dims=dims, coords=coords, name=name)
    if row["coefficients"] == "scalar":
        c = xr.DataArray([2.0, -3.0], dims="degree", coords={"degree": [0, 1]})
    else:
        c = xr.DataArray([[1.0, 3.0], [-2.0, 4.0]], dims=("degree", "band"),
                         coords={"degree": [0, 1], "band": ["u", "v"]})
    return a, c, dim


def expected_result(xr, parent, row, a, c, dim):
    if (row["rank"], row["name"], row["values"], row["index"]) == (
        "vector", "dimension", "date", "duration"
    ):
        index = a[dim].values.astype("timedelta64[ns]").astype(float)
        offsets = xr.DataArray(index, dims=dim, coords={dim: a.values}, name=dim)
        return parent(offsets, c).transpose(dim, ...)
    if row["values"] == "duration":
        a = a.copy(data=a.values.astype("timedelta64[ns]").astype(float))
    return parent(a, c)


def reporter_example(xr):
    elapsed = np.arange(6) * np.timedelta64(10, "s")
    dates = np.datetime64("2021-04-01T05:25:19", "ns") + elapsed
    a = xr.DataArray(dates, name="azimuth_time", coords={"azimuth_time": elapsed})
    coefficients = np.array([
        [2.33333335e-43, 1.62499999e-43, 2.79166678e-43],
        [-1.15316667e-30, 1.49518518e-31, 9.08833333e-31],
        [-2.50272583e-18, -1.23851062e-18, -2.99098229e-18],
        [5.83965193e-06, -1.53321770e-07, -4.84640242e-06],
        [4.44739216e06, 1.45053974e06, 5.29960857e06],
    ])
    c = xr.DataArray(coefficients, dims=("degree", "axis"),
                     coords={"degree": [4, 3, 2, 1, 0], "axis": [0, 1, 2]})
    ns = elapsed.astype("timedelta64[ns]").astype(float)
    expected = np.column_stack([np.polyval(column, ns) for column in coefficients.T])
    result = xr.polyval(a, c)
    return {
        "numbers": bool(np.allclose(result.transpose("azimuth_time", "axis").values,
                                    expected, rtol=1e-9, atol=1e-6)),
        "dimension_order": result.dims == ("azimuth_time", "axis"),
        "date_labels": bool(np.array_equal(result["azimuth_time"].values, dates)),
    }


def upstream_examples(xr, parent):
    source = (parent / "xarray/tests/test_computation.py").read_bytes()
    if hashlib.sha256(source).hexdigest() != "6ecb75c9ebc2c072aa5c6a53afed8dad25cfd553f2a8683c14bc69eee70750b4":
        raise ValueError("expected the original xarray 6599 test module")
    test = next(node for node in ast.parse(source).body
                if isinstance(node, ast.FunctionDef) and node.name == "test_polyval")
    matrix = next(decorator.args[1] for decorator in test.decorator_list
                  if isinstance(decorator.args[0], ast.List))
    # Evaluate only the fixture constructors from the digest-checked parent.
    namespace = {"np": np, "pd": pd, "xr": xr, "__builtins__": {}}
    cases = {}
    for parameter in matrix.elts:
        name = next(k.value.value for k in parameter.keywords if k.arg == "id")
        cases[name] = tuple(eval(compile(ast.Expression(arg), "<pinned fixture>", "eval"),
                                 namespace) for arg in parameter.args)
    # The one added Verified test uses a zero-intercept identity polynomial.
    cases["timedelta"] = (
        xr.DataArray(np.array([1000, 2000, 3000], dtype="timedelta64[ns]"), dims="x"),
        xr.DataArray([0, 1], dims="degree", coords={"degree": [0, 1]}),
        xr.DataArray([1000.0, 2000.0, 3000.0], dims="x"),
    )
    outcomes = {}
    for name, (coord, coeffs, expected) in cases.items():
        try:
            xr.testing.assert_allclose(xr.polyval(coord=coord, coeffs=coeffs), expected)
            outcomes[name] = True
        except Exception:
            outcomes[name] = False
    return outcomes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parent", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("model", nargs="?", choices=["gpt", "gemini", "composed"],
                        help="Also verify each outcome against this recorded candidate")
    args = parser.parse_args()
    source = args.candidate.resolve()
    sys.path.insert(0, str(source))
    import xarray as xr
    from xarray.core import computation

    if Path(xr.__file__).resolve() != source / "xarray/__init__.py":
        parser.error("the candidate checkout must supply xarray")
    parent = original_polyval(args.parent, computation)
    fit = runpy.run_path(str(HERE / "fit.py"))
    calibration, held_out = fit["load_cases"]()
    rows = calibration + held_out
    rule = fit["fit"](calibration)
    counts = {"calibration": 0, "holdout": 0}
    different = []
    for line, row in enumerate(rows, start=2):
        a, c, dim = make_inputs(xr, row)
        expected = expected_result(xr, parent, row, a, c, dim)
        try:
            actual = xr.polyval(a, c)
            xr.testing.assert_allclose(actual, expected)
            passed = actual.dims == expected.dims
        except Exception:
            passed = False
        counts[row["split"]] += int(passed)
        model = fit["choose"](row, rule) if args.model == "composed" else args.model
        if model and passed != row[model]:
            different.append(line)
    upstream = upstream_examples(xr, args.parent)
    try:
        example = reporter_example(xr)
    except Exception as error:
        example = {"numbers": False, "error": type(error).__name__}
    print(args.model or "candidate", counts, "reporter", example,
          "upstream", sum(upstream.values()), "/", len(upstream),
          "failed", [name for name, ok in upstream.items() if not ok])
    if args.model:
        if len(upstream) != 10 or sum(upstream.values()) != (9 if args.model == "gpt" else 10):
            raise SystemExit("upstream outcomes differ from the benchmark")
        if example["numbers"] != (args.model != "gemini"):
            raise SystemExit("reporter outcome differs from the benchmark")
    if different:
        raise SystemExit(f"behavior differs on CSV lines {different}")


if __name__ == "__main__":
    main()
