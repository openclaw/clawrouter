"""Run the public date-offset example and neighboring operations on a local SQL engine."""
import argparse
from contextlib import contextmanager
from datetime import date, datetime
import json
from pathlib import Path
import sys


@contextmanager
def frame_for(engine, nw):
    if engine == "spark":
        from pyspark.sql import SparkSession

        spark = (SparkSession.builder.master("local[1]").appName("narwhals-offset-replay")
                 .config("spark.driver.host", "127.0.0.1").config("spark.driver.bindAddress", "127.0.0.1")
                 .config("spark.ui.enabled", "false").config("spark.sql.shuffle.partitions", "1").getOrCreate())
        spark.sparkContext.setLogLevel("OFF")
        try:
            native = spark.sql("SELECT * FROM VALUES (1, DATE '2026-01-31'), (2, DATE '2024-03-01'), "
                               "(3, CAST(NULL AS DATE)) AS t(idx, d)")

            def collect(frame, scalar):
                result = frame.to_native()
                if not scalar:
                    result = result.orderBy("idx")
                return [row["out"] for row in result.collect()]

            yield nw.from_native(native), collect
        finally:
            spark.stop()
    else:
        import duckdb

        with duckdb.connect(":memory:", config={"threads": "1"}) as conn:
            relation = conn.sql("SELECT * FROM (VALUES (1, DATE '2026-01-31'), (2, DATE '2024-03-01'), "
                                "(3, CAST(NULL AS DATE))) AS t(idx, d)")

            def collect(frame, scalar):
                result = frame.to_native()
                if not scalar:
                    result = result.order("idx")
                return [value for value, in result.project("out").fetchall()]

            yield nw.from_native(relation), collect


def observe(checkout, engine, scope):
    sys.path.insert(0, str(checkout))
    import narwhals as nw

    if Path(nw.__file__).resolve() != checkout / "narwhals/__init__.py":
        raise ValueError("wrong narwhals source")
    expected_dates = ["2026-01-30", "2024-02-29", None]
    literal = nw.lit(date(2026, 1, 31))
    constant = 5 if engine == "spark" else 7
    with frame_for(engine, nw) as (frame, collect):
        checks = {
            "literal_offset": (lambda: frame.with_columns(literal.dt.offset_by("-1d").alias("out")), ["2026-01-30"] * 3),
            "column_offset": (lambda: frame.with_columns(nw.col("d").dt.offset_by("-1d").alias("out")), expected_dates),
            "plain_constant": (lambda: frame.with_columns(nw.lit(constant).alias("out")), [str(constant)] * 3),
            "aggregate": (lambda: frame.with_columns(nw.col("idx").sum().alias("out")), ["6"] * 3),
        }
        if scope == "all":
            checks.update({
                "mixed_select_offset": (lambda: frame.select("idx", literal.dt.offset_by("1d").alias("out")), ["2026-02-01"] * 3),
                "aggregate_plus_one": (lambda: frame.with_columns((nw.col("idx").sum() + 1).alias("out")), ["7"] * 3),
            })
            if engine == "spark":
                checks.update({
                    "arithmetic_literal": (lambda: frame.with_columns((nw.lit(3) * nw.lit(4)).alias("out")), ["12"] * 3),
                    "select_only_sum": (lambda: frame.select(nw.col("idx").sum().alias("out")), ["6"]),
                })
        rows = {}
        for key, (query, expected) in checks.items():
            try:
                values = collect(query(), key == "select_only_sum")
                actual = [value.date().isoformat() if isinstance(value, datetime)
                          else None if value is None else str(value) for value in values]
            except Exception as exc:
                actual = {"error": type(exc).__name__}
            rows[key] = {"actual": actual, "passed": actual == expected}
        return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("engine", choices=("spark", "duck"))
    parser.add_argument("scope", choices=("public", "all"))
    args = parser.parse_args()
    print(json.dumps(observe(args.checkout.resolve(), args.engine, args.scope), sort_keys=True))
