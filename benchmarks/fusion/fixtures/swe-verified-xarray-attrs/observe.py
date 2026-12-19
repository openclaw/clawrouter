"""Run public xarray.where metadata and value probes against the imported checkout."""

import argparse
import json
from pathlib import Path
import sys


def probe(make_call, expected_values, expected_attrs=None):
    try:
        result = make_call()
        values = result.values.tolist() if hasattr(result, "values") else result.tolist()
        attrs = dict(getattr(result, "attrs", {}))
    except Exception as error:
        return {"error": type(error).__name__, "passed": False}
    record = {"values": values, "attrs": attrs, "values_match": values == expected_values}
    if expected_attrs is not None:
        record["passed"] = values == expected_values and attrs == expected_attrs
    return record


def observe(xr):
    attrs = {"units": "mm", "source": "station"}
    data = xr.DataArray([1, 2], dims="time", attrs=attrs)
    marked_cond = xr.DataArray([True, False], dims="time", attrs=attrs)
    empty_cond = xr.DataArray([True, False], dims="time")
    # Each explicit keep case has a single possible metadata source.
    checks = {
        "explicit_condition": probe(lambda: xr.where(marked_cond, 5, 0, keep_attrs=True), [5, 0], attrs),
        "explicit_y": probe(lambda: xr.where(empty_cond, -1, data, keep_attrs=True), [-1, 2], attrs),
        "explicit_x": probe(lambda: xr.where(empty_cond, data, -1, keep_attrs=True), [1, -1], attrs),
        "explicit_drop": probe(lambda: xr.where(marked_cond, data, 0, keep_attrs=False), [1, 0], {}),
    }
    with xr.set_options(keep_attrs=True):
        checks["global_condition"] = probe(lambda: xr.where(data == 1, 5, 0), [5, 0], attrs)
        checks["explicit_drop_overrides_global"] = probe(
            lambda: xr.where(marked_cond, data, 0, keep_attrs=False), [1, 0], {}
        )
    with xr.set_options(keep_attrs=False):
        checks["global_drop"] = probe(lambda: xr.where(marked_cond, data, 0), [1, 0], {})
        checks["explicit_keep_overrides_global"] = probe(
            lambda: xr.where(empty_cond, data, -1, keep_attrs=True), [1, -1], attrs
        )
    # The original reports leave both precedence and default behavior open.
    different = marked_cond.assign_attrs({"units": "flag", "source": "condition"})
    observations = {
        "conflicting_sources": probe(lambda: xr.where(different, data, 0, keep_attrs=True), [1, 0]),
        "issue_scalar_choices": probe(lambda: xr.where(data == 1, 5, 0), [5, 0]),
        "issue_y_default": probe(lambda: xr.where(data == 0, -1, data), [1, 2]),
    }
    # SWE-bench lists one FAIL_TO_PASS test for this issue, test_where_attrs.
    condition = xr.DataArray([True, False], dims="x", attrs={"attr": "cond"})
    x = xr.DataArray([1, 1], dims="x", attrs={"attr": "x"})
    y = xr.DataArray([0, 0], dims="x", attrs={"attr": "y"})
    expected = xr.DataArray([1, 0], dims="x", attrs={"attr": "x"})
    try:
        xr.testing.assert_identical(expected, xr.where(condition, x, y, keep_attrs=True))
        upstream = {"passed": True}
    except Exception as error:
        upstream = {"passed": False, "error": type(error).__name__}
    return {"upstream": upstream, "checks": checks, "observations": observations}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Root of the xarray source checkout")
    source = parser.parse_args().source.resolve()
    package = source / "xarray" / "__init__.py"
    if not package.is_file():
        parser.error("source must contain the xarray package")
    sys.path.insert(0, str(source))
    import xarray

    if Path(xarray.__file__).resolve() != package:
        parser.error("the imported xarray package must belong to the requested checkout")
    print(json.dumps(observe(xarray), sort_keys=True))
