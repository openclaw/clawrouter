"""Check a public sklearn pipeline on Series, one-column and two-column inputs."""
import json
import sys
from pathlib import Path


def observe(checkout):
    import numpy as np
    import pandas as pd
    from sklearn.pipeline import make_pipeline

    sys.path.insert(0, str(checkout))
    from skrub import DatetimeEncoder, SquashingScaler
    from skrub import _single_column_transformer as source

    if Path(source.__file__).resolve() != checkout / "skrub/_single_column_transformer.py":
        raise ValueError("wrong Skrub checkout")

    def estimator():
        return make_pipeline(DatetimeEncoder(resolution="second"), SquashingScaler())

    def values(array):
        return np.asarray(array, dtype=float).round(6).tolist()

    train = pd.Series(
        pd.to_datetime(["2024-04-14", "2024-05-15", "2024-08-21"]),
        name="birthday", index=[3, 0, 7],
    )
    test = pd.Series(
        pd.to_datetime(["2024-06-11", "2025-02-23"]), name="birthday", index=[9, 4],
    )
    expected_values = json.loads(Path(__file__).with_name("series-values.json").read_bytes())
    double_train = pd.concat([train, train.rename("second")], axis=1)
    double_test = pd.concat([test, test.rename("second")], axis=1)
    cases = [
        ("series", train, test),
        ("one_column_frame", train.to_frame(), test.to_frame()),
        ("two_column_frame", double_train, double_test),
    ]
    results = {}
    for name, train_input, test_input in cases:
        # Fit on a valid Series separately so a failed fit cannot mask the transform outcome.
        fitted = estimator().fit(train)
        for operation, method, input_data, wanted in [
            ("fit_transform", estimator().fit_transform, train_input, expected_values["fit_transform"]),
            ("held_transform", fitted.transform, test_input, expected_values["held_transform"]),
        ]:
            expected = {"error": "ValueError"} if name == "two_column_frame" else {"values": wanted}
            try:
                actual = {"values": values(method(input_data))}
            except Exception as error:
                actual = {"error": type(error).__name__, "message": str(error)}
            passed = actual.get("error") == expected["error"] if "error" in expected else actual == expected
            results[f"{name}.{operation}"] = {"actual": actual, "expected": expected, "passed": passed}
    return results


if __name__ == "__main__":
    print(json.dumps(observe(Path(sys.argv[1]).resolve()), allow_nan=False))
