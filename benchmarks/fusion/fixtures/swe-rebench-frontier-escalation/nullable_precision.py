"""Check nullable integers at the Bokeh Line data source before JavaScript serialization."""
import argparse
import json
import sys
from pathlib import Path


def run(checkout):
    sys.path.insert(0, str(checkout))
    import holoviews as hv
    import numpy as np
    import pandas as pd

    if Path(hv.__file__).resolve().parent != checkout / "holoviews":
        raise RuntimeError("Expected to import the supplied HoloViews checkout")
    hv.extension("bokeh")
    first = 2**53 + 1
    expected = [first, first, None, None, first + 2]
    series = pd.array([first, None, first + 2], dtype="UInt64")
    frame = pd.DataFrame({"a": [1, 2, 3], "b": series})
    curve = hv.Curve(frame, kdims=["a"], vdims=["b"]).opts(interpolation="steps-post")
    try:
        plot = hv.render(curve, backend="bokeh")
    except (TypeError, ValueError) as error:
        return {"expected": expected, "error": str(error), "passed": False}
    (line,) = [renderer for renderer in plot.renderers
               if type(getattr(renderer, "glyph", None)).__name__ == "Line"]
    column = line.data_source.data[getattr(line.glyph.y, "field", line.glyph.y)]
    actual = [None if pd.isna(v) else v.item() if isinstance(v, np.generic) else v
              for v in column]
    return {"expected": expected, "actual": actual, "passed": actual == expected}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    result = run(parser.parse_args().checkout.resolve())
    print(json.dumps(result, allow_nan=False))
    sys.exit(0 if result["passed"] else 1)
