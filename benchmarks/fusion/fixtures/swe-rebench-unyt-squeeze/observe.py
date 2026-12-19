"""Execute bounded squeeze inputs on a materialized upstream checkout."""
import json
import sys
from pathlib import Path


ROUTES = ("method", "numpy", "dask")
PUBLIC = [
    {"route": "method", "shape": [1], "axis": "omit"},
    {"route": "method", "shape": [1, 2], "axis": 0},
    {"route": "method", "shape": [2, 1], "axis": 0},
    {"route": "method", "shape": [2], "axis": []},
]


def valid(spec):
    if not isinstance(spec, dict) or set(spec) != {"route", "shape", "axis"}:
        return False
    shape, axis = spec["shape"], spec["axis"]
    if spec["route"] not in ROUTES or not isinstance(shape, list) or len(shape) > 4:
        return False
    if any(type(n) is not int or n not in range(4) for n in shape):
        return False
    return (axis == "omit" or axis is None or type(axis) is int and abs(axis) <= 4
            or isinstance(axis, list) and len(axis) <= 4 and all(type(i) is int and abs(i) <= 4 for i in axis))


def matrix():
    # Inputs are shared across routes. Some overlap the public checks and the nomination.
    return [{"route": route, "shape": shape, "axis": axis}
            for route in ROUTES
            for shape in [[], [1], [2], [1, 1], [1, 3, 1], [0, 1]]
            for axis in ["omit", None, 0, -1, [], [0, -1]]]


def observe(checkout, specs):
    import numpy as np

    sys.path.insert(0, str(checkout))
    import unyt as u

    if Path(u.__file__).resolve() != checkout / "unyt/__init__.py":
        raise ValueError("unexpected unyt source")
    rows = []
    for spec in specs:
        if not valid(spec):
            raise ValueError("invalid input specification")
        route, shape, axis = spec["route"], spec["shape"], spec["axis"]
        kw = {} if axis == "omit" else {"axis": tuple(axis) if isinstance(axis, list) else axis}
        raw = np.arange(int(np.prod(shape)), dtype=np.int16).reshape(shape)
        try:
            expected = np.squeeze(raw, **kw)
            expected_error = None
        except (IndexError, ValueError, TypeError) as exc:
            expected_error = type(exc).__name__
        if route == "dask":
            import dask.array as da
            from unyt.dask_array import unyt_from_dask

            array = unyt_from_dask(da.from_array(raw, chunks=raw.shape or ()), "m")
        else:
            array = u.unyt_array(raw, "m", name="length")
        try:
            out = np.squeeze(array, **kw) if route == "numpy" else array.squeeze(**kw)
            if route == "dask":
                out = out.compute(scheduler="synchronous")
            observed = {"class": type(out).__name__, "quantity": isinstance(out, u.unyt_quantity),
                        "shape": list(np.shape(out)),
                        "unit": str(getattr(out, "units", None)), "dtype": str(np.asarray(out).dtype),
                        "values": np.asarray(out).tolist()}
            passed = (expected_error is None and observed["quantity"] == (expected.shape == ())
                      and tuple(observed["shape"]) == expected.shape and observed["unit"] == "m"
                      and np.asarray(out).dtype == expected.dtype and np.array_equal(np.asarray(out), expected))
        except (IndexError, ValueError, TypeError, AttributeError, NotImplementedError) as exc:
            observed = {"error": type(exc).__name__}
            passed = expected_error == observed["error"]
        rows.append({
            "input": spec,
            "expected_shape": None if expected_error else list(expected.shape),
            "expected_error": expected_error,
            "actual": observed,
            "passed": bool(passed),
        })
    return rows


if __name__ == "__main__":
    checkout = Path(sys.argv[1]).resolve()
    mode = sys.argv[2]
    specs = PUBLIC if mode == "public" else matrix() if mode == "matrix" else json.loads(sys.argv[2])
    print(json.dumps(observe(checkout, specs), sort_keys=True))
