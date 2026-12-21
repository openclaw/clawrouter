"""Execute the published grader in disposable child processes inside the offline container."""

import ast
import json
import os
import random
import signal
import sys
import typing
import warnings


def code_for_case(context, index, count):
    if index is None:
        return compile(context, "<upstream>", "exec")
    tree = ast.parse(context)
    functions = [
        f
        for f in tree.body
        if isinstance(f, ast.FunctionDef) and f.name == "test_execution"
    ]
    if len(functions) != 1:
        raise ValueError("unexpected test_execution")
    loops = [n for n in ast.walk(functions[0]) if isinstance(n, ast.For)]
    if (
        len(loops) != 1
        or ast.unparse(loops[0].iter) != f"range({count})"
        or not 0 <= index < count
    ):
        raise ValueError("unexpected indexed upstream loop")
    loops[0].iter = ast.copy_location(
        ast.Tuple(elts=[ast.Constant(value=index)], ctx=ast.Load()), loops[0].iter
    )
    return compile(ast.fix_missing_locations(tree), "<one upstream case>", "exec")


def start_case(context, code, *, categorize=False):

    import numpy as np

    pid = os.fork()
    if not pid:
        with open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), 1)
            os.dup2(sink.fileno(), 2)
        signal.alarm(120)
        random.seed(42)
        np.random.seed(42)
        try:
            ns = {}
            exec(context, ns)  # noqa: S102 -- exact upstream program in the sandboxed child
            ns["test_execution"](code)
            if "test_string" in ns:
                ns["test_string"](code)
        except ModuleNotFoundError:
            # A missing runtime dependency needs investigation before grading.
            os._exit(2)
        except AssertionError:
            os._exit(3 if categorize else 1)
        except SyntaxError:
            os._exit(4 if categorize else 1)
        except BaseException:  # noqa: BLE001 -- any candidate exception fails its case
            os._exit(1)
        os._exit(0)
    return pid


def case_outcome(pid, *, categorize=False, inventory=False):
    _, status = os.waitpid(pid, 0)
    exitcode = os.waitstatus_to_exitcode(status)
    if exitcode == -signal.SIGALRM:
        return "timeout"
    if exitcode == 2:
        if inventory:
            return "missing_module"
        raise RuntimeError("missing module in execution environment")
    if categorize and exitcode in (1, 3, 4):
        return {1: "exception", 3: "assertion", 4: "syntax"}[exitcode]
    if exitcode not in (0, 1):
        raise RuntimeError(f"graded child terminated with status {exitcode}")
    return "pass" if exitcode == 0 else "fail"


def reference_inventory(tasks):
    rows = []
    for item in tasks:
        count = item["count"]
        outcomes = []
        for index in [None, *range(count)]:
            context = code_for_case(item["context"], index, count)
            outcomes.append(
                case_outcome(start_case(context, item["reference"]), inventory=True)
            )
        rows.append({"id": item["id"], "outcomes": outcomes})
    return rows


def first_case_reasons(tasks, postprocess):
    rows = []
    for item in tasks:
        context = code_for_case(item["context"], 0, item["count"])
        if case_outcome(start_case(context, item["reference"])) != "pass":
            raise ValueError(f"public reference failed: {item['id']}")
        text = item["anchor"]
        code = postprocess(text) if text is not None else None
        category = "unavailable"
        if isinstance(code, str) and code.strip():
            category = case_outcome(
                start_case(context, code, categorize=True), categorize=True
            )
        rows.append({"id": item["id"], "category": category})
    return rows


def evaluate(payload):
    sys.path.append("/packages")
    import numpy
    import pandas
    import scipy

    if (sys.version_info[:2], numpy.__version__, pandas.__version__) != (
        (3, 10),
        "1.26.4",
        "1.5.3",
    ):
        raise ValueError("runtime differs from pinned evaluation")
    if scipy.__version__ != "1.12.0":
        raise ValueError("expected scipy 1.12.0")
    warnings.simplefilter("ignore")
    support = {}
    if payload.get("panel") in (
        "origin-transfer",
        "matched-draws",
        "matched-public-errors",
    ):
        import dask
        import dask.dataframe
        import yaml

        if (yaml.__version__, dask.__version__) != ("6.0.2", "2023.12.1"):
            raise ValueError("transfer evaluation packages differ")
        support = {"pyyaml": yaml.__version__, "dask": dask.__version__}
    if payload.get("panel") == "reference-inventory":
        return reference_inventory(payload["tasks"])
    namespace = {"List": typing.List}  # noqa: UP006 -- exact upstream annotation binding
    exec(payload["postprocessor"], namespace)  # noqa: S102 -- hash-pinned upstream function
    if payload.get("panel") == "matched-public-errors":
        return first_case_reasons(payload["tasks"], namespace["postprocess"])
    rows = []
    for item in payload["tasks"]:
        count = item["count"]
        contexts = [
            code_for_case(item["context"], i, count) for i in [None, *range(count)]
        ]
        scores = {}
        for name, text in item["codes"].items():
            local = payload.get("panel") == "matched-draws" and name != "reference"
            if local and text is None:
                code = None
            else:
                code = text if name == "reference" else namespace["postprocess"](text)
            if local and (code is None or (isinstance(code, str) and not code.strip())):
                scores[name] = {
                    "available": False,
                    "full": False,
                    "public": False,
                    "held": [False] * (count - 1),
                }
                continue
            if not isinstance(code, str) or not code.strip():
                raise ValueError("empty candidate")
            try:
                children = [start_case(ctx, code) for ctx in contexts]
                archive = (
                    payload.get("panel") == "archived-submissions"
                    and name != "reference"
                )
                outcomes = [case_outcome(pid, inventory=archive) for pid in children]
                if "missing_module" in outcomes:
                    # Retain all native verdicts. A missing optional dependency leaves
                    # that execution ungraded on this runtime.
                    full, first, *held = [
                        None if v == "missing_module" else v == "pass" for v in outcomes
                    ]
                    scores[name] = {
                        "status": "missing_module",
                        "full": full,
                        "public": first,
                        "held": held,
                        "outcomes": outcomes,
                    }
                    continue
                full, *cases = [result == "pass" for result in outcomes]
            except RuntimeError as exc:
                raise RuntimeError(f"problem {item['id']} {name}: {exc}") from exc
            if full != all(cases):
                raise ValueError(
                    f"isolated cases do not reconstruct full verdict: {item['id']} {name}"
                )
            scores[name] = {"full": full, "public": cases[0], "held": cases[1:]}
            if local:
                scores[name]["available"] = True
            if "timeout" in outcomes:
                labels = ["full", *[f"case-{i + 1}" for i in range(count)]]
                scores[name]["timeouts"] = [
                    label
                    for label, result in zip(labels, outcomes, strict=True)
                    if result == "timeout"
                ]
        if not scores["reference"]["full"]:
            raise ValueError(f"reference failed: {item['id']}")
        rows.append({"id": item["id"], "origin": item["origin"], "scores": scores})
    return {
        **support,
        "python": sys.version.split()[0],
        "pandas": pandas.__version__,
        "numpy": numpy.__version__,
        "rows": rows,
    }


if __name__ == "__main__":
    print(json.dumps(evaluate(json.load(sys.stdin))))
