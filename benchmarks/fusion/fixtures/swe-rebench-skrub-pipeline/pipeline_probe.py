"""Compare a configured estimator inside Skrub with one clone per input column."""

import json
import sys
from pathlib import Path


def make_pipeline(family, shape):
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler
    from skrub import DatetimeEncoder, SquashingScaler

    first = (
        DatetimeEncoder(resolution="second") if family == "date" else StandardScaler()
    )
    if shape == "bare":
        return first
    steps = [("first", first), ("scale", SquashingScaler())]
    if shape == "nested":
        steps = [("inner", Pipeline(steps))]
    elif shape == "pass-first":
        steps.insert(0, ("skip", "passthrough"))
    elif shape == "none-first":
        steps.insert(0, ("skip", None))
    elif shape == "nested-pass":
        steps = [("skip", "passthrough"), ("inner", Pipeline(steps))]
    elif shape != "pipeline":
        raise ValueError(shape)
    return Pipeline(steps)


def sample(family, held, variant="original"):
    import pandas as pd

    if family == "date":
        rows = [
            ["2024-04-14", "2024-05-15", "2024-06-19"],
            ["2024-02-01", "2024-03-14", "2024-05-12"],
        ]
        if held:
            rows = [["2026-01-11", "2026-02-02"], ["2025-10-10", "2025-11-01"]]
        values = [pd.to_datetime(r) for r in rows]
    else:
        values = (
            [[1.0, 2.0, 5.0], [4.0, -2.0, 8.0]]
            if not held
            else [[3.0, 7.0], [8.0, -1.0]]
        )
    frame = pd.DataFrame(
        {"left": values[0], "right": values[1]}, index=[12, 3] if held else [7, 11, 2]
    )
    if variant == "reversed":
        return frame.iloc[::-1].copy()
    if variant == "shifted":
        return frame + (pd.Timedelta(days=17) if family == "date" else -4.25)
    if variant != "original":
        raise ValueError(variant)
    return frame


def snapshot(frame):
    import numpy as np
    import pandas as pd

    if not isinstance(frame, pd.DataFrame):
        raise TypeError(f"expected DataFrame, got {type(frame).__name__}")
    return {
        "columns": list(frame.columns),
        "index": frame.index.tolist(),
        "values": np.round(frame.to_numpy(dtype="float64"), 6).tolist(),
    }


def scenario(case):
    import pandas as pd
    from sklearn.preprocessing import StandardScaler
    from skrub import ApplyToCols, DatetimeEncoder, SquashingScaler, TableVectorizer

    family, shape, route = (case[k] for k in ("family", "shape", "route"))
    est = make_pipeline(family, shape)
    variant = case.get("variant", "original")
    train, held = sample(family, False, variant), sample(family, True, variant)
    expected_train, expected_held = [], []
    for name in train:
        # Compose just the requested transforms outside Skrub's wrapper.
        if family == "date":
            first = DatetimeEncoder(resolution="second")
            fitted = first.fit_transform(train[name])
            transformed = first.transform(held[name])
        else:
            first = StandardScaler().set_output(transform="pandas")
            fitted = first.fit_transform(train[[name]])
            transformed = first.transform(held[[name]])
        if shape != "bare":
            scaler = SquashingScaler().set_output(transform="pandas")
            transformed_train = scaler.fit_transform(fitted)
            transformed = scaler.transform(transformed)
            fitted = transformed_train
        expected_train.append(fitted)
        expected_held.append(transformed)
    expected = {
        "fit": snapshot(pd.concat(expected_train, axis=1)),
        "transform": snapshot(pd.concat(expected_held, axis=1)),
    }
    wrapped = (
        TableVectorizer(**{"datetime" if family == "date" else "numeric": est})
        if route == "vectorizer"
        else ApplyToCols(est)
    )
    try:
        actual = {
            "fit": snapshot(wrapped.fit_transform(train)),
            "transform": snapshot(wrapped.transform(held)),
        }
    except Exception as error:
        cause = error
        while cause.__cause__ is not None:
            cause = cause.__cause__
        actual = {
            "error": type(error).__name__,
            "cause": type(cause).__name__,
            "detail": str(cause),
        }
    return {"id": case["id"], "expected": expected, "actual": actual}


def run(checkout, cases):
    root = checkout.resolve()
    sys.path.insert(0, str(root))
    from skrub import _apply_to_cols

    if Path(_apply_to_cols.__file__).resolve() != root / "skrub/_apply_to_cols.py":
        raise ValueError("wrong Skrub checkout")
    return [scenario(case) for case in cases]


if __name__ == "__main__":
    cases = json.loads(Path(sys.argv[2]).read_bytes())
    Path(sys.argv[3]).write_text(
        json.dumps(run(Path(sys.argv[1]), cases), allow_nan=False)
    )
