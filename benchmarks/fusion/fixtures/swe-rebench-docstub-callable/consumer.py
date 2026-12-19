"""Generate an actual stub and check both a valid and an invalid callback at its call site."""

import ast
import json
import os
import subprocess
import sys
from pathlib import Path

MODULE = '''def run_handler(cb):
    """Call a plugin with a sample and an index.

    Parameters
    ----------
    cb : Callable[[float, int], str]
        Receives the measured value and its index.

    Returns
    -------
    str
        The handler result.
    """
    return cb(2.5, 1)
'''
GOOD = """from hooks import run_handler
def handler(sample: float, index: int) -> str:
    return str(sample + index)
result: str = run_handler(handler)
"""
BAD = """from hooks import run_handler
def no_args() -> str:
    return "wrong arity"
run_handler(no_args)
"""


def check(repo, root):
    package = root / "src" / "hooks"
    package.mkdir(parents=True)
    (package / "__init__.py").write_text(MODULE)
    out = root / "typing" / "hooks"
    env = {
        "HOME": str(root),
        "TMPDIR": str(root),
        "PATH": os.pathsep.join((str(Path(sys.executable).parent), os.defpath)),
        "LANG": "C.UTF-8",
    }
    bootstrap = "import runpy,sys;sys.path.insert(0,sys.argv.pop(1));runpy.run_module('docstub',run_name='__main__')"
    cli = subprocess.run(
        [
            sys.executable,
            "-I",
            "-B",
            "-c",
            bootstrap,
            str(repo / "src"),
            "run",
            "--quiet",
            "--no-cache",
            "--workers",
            "1",
            "-o",
            str(out),
            str(package),
        ],
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    stub = out / "__init__.pyi"
    if cli.returncode not in (0, 1) or (
        cli.returncode == 1
        and "Invalid syntax in docstring type annotation" not in cli.stderr
    ):
        raise RuntimeError(
            f"Docstub exited {cli.returncode} or produced no stub: {cli.stderr[-500:]}"
        )
    if not stub.exists():
        return {"cli_exit": cli.returncode, "stub_written": False}
    module = ast.parse(stub.read_text())
    (fn,) = [
        n
        for n in module.body
        if isinstance(n, ast.FunctionDef) and n.name == "run_handler"
    ]
    annotation = (
        ast.unparse(fn.args.args[0].annotation)
        if fn.args.args[0].annotation is not None
        else None
    )
    result = {
        "cli_exit": cli.returncode,
        "stub_written": True,
        "annotation": annotation,
    }
    env["MYPYPATH"] = str(out.parent)
    for key, code in (("good", GOOD), ("bad", BAD)):
        name = key + ".py"
        (root / name).write_text(code)
        checked = subprocess.run(
            [
                sys.executable,
                "-I",
                "-B",
                "-m",
                "mypy",
                "--config-file=/dev/null",
                "--no-incremental",
                "--cache-dir=/dev/null",
                "--no-error-summary",
                "--no-pretty",
                "--show-error-codes",
                name,
            ],
            cwd=root,
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        errors = [line for line in checked.stdout.splitlines() if ": error:" in line]
        if checked.returncode not in (0, 1) or (checked.returncode == 1) != bool(
            errors
        ):
            raise RuntimeError("checker did not complete the client check")
        result[key + "_accepted"] = checked.returncode == 0
        result[key + "_rejected_for_callback"] = bool(errors) and all(
            line.startswith(name + ":") and "[arg-type]" in line for line in errors
        )
    return result


if __name__ == "__main__":
    print(
        json.dumps(
            check(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()),
            sort_keys=True,
        )
    )
