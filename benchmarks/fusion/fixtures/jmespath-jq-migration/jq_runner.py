"""Run inside the disposable offline container. Each filter receives only one document."""

import json
import resource
import signal
import subprocess
import sys
import tempfile


def limit():
    resource.setrlimit(resource.RLIMIT_CPU, (2, 2))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 * 1024, 64 * 1024))
    resource.setrlimit(resource.RLIMIT_AS, (96 * 1024**2, 96 * 1024**2))


def run(code, document):
    if code is None:
        return {"status": "unavailable"}
    with tempfile.TemporaryFile() as output:
        try:
            result = subprocess.run(
                ["/jq", "-cM", "--", code],
                input=json.dumps(document, ensure_ascii=True).encode() + b"\n",
                stdin=None,
                stdout=output,
                stderr=subprocess.DEVNULL,
                timeout=3,
                preexec_fn=limit,
                env={},
                check=False,
            )
        except subprocess.TimeoutExpired:
            return {"status": "timeout"}
        if result.returncode:
            if result.returncode in (-signal.SIGXFSZ, -signal.SIGKILL):
                return {"status": "resource-limit"}
            return {
                "status": "compile-error"
                if result.returncode == 3
                else "execution-error"
            }
        output.seek(0)
        lines = output.read().splitlines()
    if not lines:
        return {"status": "no-output"}
    if len(lines) != 1:
        return {"status": "multiple-outputs"}
    try:
        return {"status": "ok", "value": json.loads(lines[0])}
    except (ValueError, UnicodeDecodeError):
        return {"status": "invalid-output"}


if __name__ == "__main__":
    if subprocess.check_output(["/jq", "--version"], env={}).strip() != b"jq-1.8.2":
        raise ValueError("unexpected jq version")
    data = json.load(sys.stdin)
    print(
        json.dumps([[run(job["code"], doc) for doc in job["inputs"]] for job in data])
    )
