"""Render only the first public case and output in the pinned grading container."""

import ast
import json
import os
import random
import signal
import sys
import typing
import warnings

EXPECTED = """def test_execution(solution: str):
    code = exec_context.replace('[insert]', solution)
    for i in range({count}):
        test_input, expected_result = generate_test_case(i + 1)
        test_env = {{'test_input': test_input}}
        exec(code, test_env)
        assert exec_test(test_env['result'], expected_result)
"""


def render(value):
    text = type(value).__name__ + ": " + repr(value)
    return text if len(text) <= 800 else text[:797] + "..."


def feedback(item, postprocess):
    import numpy as np

    tree = ast.parse(item["context"])
    (runner,) = [
        f
        for f in tree.body
        if isinstance(f, ast.FunctionDef) and f.name == "test_execution"
    ]
    if ast.dump(runner) != ast.dump(
        ast.parse(EXPECTED.format(count=item["count"])).body[0]
    ):
        raise ValueError("unexpected native execution convention")
    random.seed(42)
    np.random.seed(42)
    namespace = {}
    exec(compile(tree, "<upstream>", "exec"), namespace)  # noqa: S102 -- pinned benchmark in the isolated child
    sample, expected = namespace["generate_test_case"](1)
    out = {"input": render(sample), "expected": render(expected)}
    text = item["anchor"]
    code = postprocess(text) if text is not None else None
    if not isinstance(code, str) or not code.strip():
        return {**out, "actual": "unavailable"}
    env = {"test_input": sample}
    try:
        exec(namespace["exec_context"].replace("[insert]", code), env)  # noqa: S102 -- candidate runs in the isolated child
        result = env["result"]
    except ModuleNotFoundError:
        raise
    except Exception as err:  # noqa: BLE001 -- only the error class leaves the child
        return {**out, "actual": "raised " + type(err).__name__}
    # Some comparators mutate their inputs. Capture the result before checking it.
    actual = render(result)
    try:
        passed = namespace["exec_test"](result, expected)
    except ModuleNotFoundError:
        raise
    except Exception:  # noqa: BLE001 -- native comparator rejected the result
        passed = False
    if passed:
        raise ValueError("public result disagrees with the frozen failing anchor")
    return {**out, "actual": actual}


def run(item, postprocess):
    rd, wr = os.pipe()
    pid = os.fork()
    if not pid:
        os.close(rd)
        with open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), 1)
            os.dup2(sink.fileno(), 2)
        signal.alarm(120)
        try:
            result = feedback(item, postprocess)
            with os.fdopen(wr, "w") as pipe:
                json.dump(result, pipe)
        except BaseException as err:  # noqa: BLE001 -- communicate child failure to its parent
            os._exit(2 if isinstance(err, ModuleNotFoundError) else 1)
        os._exit(0)
    os.close(wr)
    with os.fdopen(rd) as pipe:
        output = pipe.read()
    _, status = os.waitpid(pid, 0)
    if status != 0:
        raise ValueError(
            f"public feedback failed on {item['id']} with status {os.waitstatus_to_exitcode(status)}"
        )
    return {"id": item["id"], **json.loads(output)}


if __name__ == "__main__":
    sys.path.append("/packages")
    import numpy as np
    import pandas as pd

    warnings.simplefilter("ignore")
    data = json.load(sys.stdin)
    scope = {"List": typing.List}  # noqa: UP006 -- pinned upstream annotation
    exec(data["postprocessor"], scope)  # noqa: S102 -- pinned upstream postprocessor
    with (
        pd.option_context(
            "display.max_rows",
            5,
            "display.max_columns",
            6,
            "display.width",
            100,
            "display.max_colwidth",
            48,
        ),
        np.printoptions(threshold=24, edgeitems=3),
    ):
        print(json.dumps([run(t, scope["postprocess"]) for t in data["tasks"]]))
