"""Measure explicit if outcomes in individual archived programs inside the offline grader."""

import ast
import json
import subprocess
import sys

MARKER = "_fusion_record_branch_"


def instrument(code):
    tree = ast.parse(code)
    if MARKER in code:
        raise ValueError("reserved measurement name in submission")
    branches = [node for node in ast.walk(tree) if isinstance(node, ast.If)]
    for index, node in enumerate(branches):
        # Test the original expression exactly once, in its original scope.
        bit = ast.IfExp(node.test, ast.Constant(True), ast.Constant(False))
        node.test = ast.Call(
            ast.Name(MARKER, ast.Load()), [ast.Constant(index), bit], []
        )
    return ast.unparse(ast.fix_missing_locations(tree)), len(branches)


RECORD = """
_fusion_hits_ = set()
def _fusion_record_branch_(i, b):
    _fusion_hits_.add(2 * i + int(b))
    return b
"""


def measure(prelude, code, cases):
    try:
        transformed, branches = instrument(code)
    except (SyntaxError, ValueError):
        return {"decisions": None, "covered": None, "checks": None}
    if "_fusion_hits_" in code:
        raise ValueError("reserved measurement name in submission")
    hits, checks = set(), []
    for case in cases:
        script = (
            prelude
            + RECORD
            + "\nexec(compile("
            + repr(transformed)
            + ", '<answer>', 'exec'))\n"
            + f"_fusion_result_ = getattr(Solution(), {case['method']!r})(*{case['args']!r})\n"
            + "print('__TRACE__', __import__('json').dumps([sorted(_fusion_hits_), _fusion_result_]))"
        )
        try:
            proc = subprocess.run(
                [sys.executable, "-I", "-c", script],
                capture_output=True,
                text=True,
                timeout=4,
                check=False,
            )
        except subprocess.TimeoutExpired:
            checks.append("timeout")
            continue
        if proc.returncode:
            if "ModuleNotFoundError: No module named" in proc.stderr:
                raise RuntimeError("missing dependency in branch grader")
            checks.append("error")
            continue
        line = proc.stdout.splitlines()[-1]
        if not line.startswith("__TRACE__ "):
            raise ValueError("missing branch trace")
        ids, result = json.loads(line.removeprefix("__TRACE__ "))
        if not all(type(i) is int and 0 <= i < 2 * branches for i in ids):
            raise ValueError("out-of-range branch outcome")
        hits.update(ids)
        if case.get("unordered"):
            passed = (
                isinstance(result, list)
                and all(type(n) is int for n in result)
                and sorted(result) == sorted(case["expected"])
            )
        else:
            passed = result == case["expected"]
        checks.append("pass" if passed else "wrong")
    return {"decisions": branches, "covered": len(hits), "checks": checks}


if __name__ == "__main__":
    request = json.load(sys.stdin)
    print(
        json.dumps(
            [
                measure(request["prelude"], code, cases)
                for code, cases in request["jobs"]
            ]
        )
    )
