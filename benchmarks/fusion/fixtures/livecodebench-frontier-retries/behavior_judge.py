"""Return a signature only for complete, typed program behavior on supplied inputs."""

import json
import subprocess
import sys

CHILD = """
import contextlib, hashlib, json, sys
prelude, code, method, kind, unordered, arguments = json.load(sys.stdin)
try:
    compiled = compile(code, "<candidate>", "exec")
    outputs = []
    with open("/dev/null", "w") as sink, contextlib.redirect_stdout(sink):
        for args in arguments:
            scope = {}
            exec(prelude, scope)
            exec(compiled, scope)
            value = getattr(scope["Solution"](), method)(*args)
            if kind == "indices":
                if type(value) is not list or not all(type(v) is int for v in value):
                    raise ValueError("bad list")
                if unordered:
                    value = sorted(value)
            elif type(value) is not {"bool":bool,"int":int,"str":str}[kind]:
                raise ValueError("bad scalar")
            outputs.append(value)
    print(hashlib.sha256(json.dumps(outputs,separators=(",",":")).encode()).hexdigest())
except ModuleNotFoundError as exc:
    print(exc.name, file=sys.stderr)
    sys.exit(2)
except BaseException:
    sys.exit(1)
"""


def run(job):
    try:
        r = subprocess.run(
            [sys.executable, "-I", "-c", CHILD],
            input=json.dumps(job),
            text=True,
            capture_output=True,
            timeout=6,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return None
    if r.returncode == 2:
        raise RuntimeError(f"missing execution dependency: {r.stderr.strip()}")
    if r.returncode not in (0, 1):
        raise RuntimeError(f"probe process exited {r.returncode}")
    return r.stdout.strip() if r.returncode == 0 else None


if __name__ == "__main__":
    data = json.load(sys.stdin)
    print(json.dumps([run([data["prelude"], *job]) for job in data["jobs"]]))
