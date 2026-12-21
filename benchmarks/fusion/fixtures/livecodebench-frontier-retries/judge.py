"""Run public examples in separate child processes inside a disposable container."""

import json
import subprocess
import sys

PRELUDE = """
from __future__ import annotations
import sys
sys.path.insert(0, "/deps")
from typing import *
from collections import *
from functools import *
from itertools import *
from bisect import *
from heapq import *
from math import *
import bisect, collections, functools, heapq, itertools, math, typing
"""


def judge(code, case):
    if "method" in case:
        program = PRELUDE + "\nexec(compile(" + repr(code) + ", '<answer>', 'exec'))\n"
        program += f"print('__LCB_VALUE__', __import__('json').dumps(getattr(Solution(), {case['method']!r})(*{case['args']!r})))"
    else:
        program = (
            "import sys; sys.path.insert(0, '/deps')\nexec(compile("
            + repr(code)
            + ", '<answer>', 'exec'))"
        )
    try:
        proc = subprocess.run(
            [sys.executable, "-I", "-c", program],
            input=case.get("stdin", ""),
            text=True,
            capture_output=True,
            check=False,
            timeout=4,
        )
    except subprocess.TimeoutExpired:
        return "timeout"
    if proc.returncode:
        if "ModuleNotFoundError: No module named" in proc.stderr:
            raise RuntimeError(
                next(
                    l
                    for l in reversed(proc.stderr.splitlines())
                    if "ModuleNotFoundError:" in l
                )
            )
        return "error"
    if "method" in case:
        last = proc.stdout.splitlines()[-1:] or [""]
        if not last[0].startswith("__LCB_VALUE__ "):
            return "error"
        value = json.loads(last[0].removeprefix("__LCB_VALUE__ "))
        if case.get("unordered"):
            ok = (
                isinstance(value, list)
                and all(type(n) is int for n in value)
                and sorted(value) == sorted(case["expected"])
            )
        else:
            ok = value == case["expected"]
    else:
        ok = [s.lower() for s in proc.stdout.split()] == [
            s.lower() for s in case["expected"]
        ]
    return "pass" if ok else "wrong"


if __name__ == "__main__":
    print(json.dumps([judge(code, case) for code, case in json.load(sys.stdin)]))
