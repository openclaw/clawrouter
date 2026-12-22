"""Run each compiler on one syntax tree in a bounded subprocess of the offline container."""

import json
import resource
import subprocess
import sys
import tempfile

CHILD = """
import json, sys
source, tree = json.load(sys.stdin)
scope = {"__name__": "submission"}
exec(compile(source, "<compiler>", "exec"), scope)
result = scope["emit"](tree)
if not isinstance(result, str) or not result.strip() or len(result.encode()) > 32768:
    raise ValueError("invalid emitted filter")
print(json.dumps(result))
"""


def limit():
    resource.setrlimit(resource.RLIMIT_CPU, (2, 2))
    resource.setrlimit(resource.RLIMIT_AS, (128 * 1024**2, 128 * 1024**2))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 * 1024, 64 * 1024))


def compile_query(source, tree):
    if source is None:
        return None
    with tempfile.TemporaryFile() as output:
        try:
            result = subprocess.run(
                [sys.executable, "-IS", "-c", CHILD],
                input=json.dumps([source, tree]).encode(),
                stdout=output,
                stderr=subprocess.DEVNULL,
                env={},
                timeout=3,
                preexec_fn=limit,
                check=False,
            )
        except subprocess.TimeoutExpired:
            return None
        if result.returncode:
            return None
        output.seek(0)
        try:
            value = json.load(output)
        except (UnicodeDecodeError, ValueError):
            return None
    return (
        value
        if isinstance(value, str) and value.strip() and len(value.encode()) <= 32768
        else None
    )


if __name__ == "__main__":
    req = json.load(sys.stdin)
    print(
        json.dumps(
            [
                [compile_query(source, tree) for tree in req["trees"]]
                for source in req["sources"]
            ]
        )
    )
