"""Run the parent checkout's unit tests against a selected Django source tree."""
import json
import os
from pathlib import Path
import runpy
import sys
import unittest


def observe(source, tests, label):
    sys.path[:0] = [str(source), str(tests)]
    import django
    if Path(django.__file__).resolve() != source / "django/__init__.py":
        raise ValueError("incorrect Django source")
    os.environ["DJANGO_SETTINGS_MODULE"] = "test_sqlite"
    results = []
    original = unittest.TextTestRunner.run

    def capture(runner, suite):
        def names(test):
            if isinstance(test, unittest.TestSuite):
                for child in test:
                    yield from names(child)
            else:
                yield test.id()

        methods = sorted(names(suite))
        result = original(runner, suite)
        if result.testsRun != len(methods) or len(set(methods)) != len(methods):
            raise RuntimeError("incomplete or duplicate suite")
        passed = result.wasSuccessful() and not result.skipped and not result.expectedFailures
        results.append({"methods": methods, "passed": bool(passed)})
        return result

    unittest.TextTestRunner.run = capture
    script = str(tests / "runtests.py")
    sys.argv = [script, label, "--parallel=1", "--verbosity=0"]
    code = 0
    try:
        runpy.run_path(script, run_name="__main__")
    except SystemExit as exit_status:
        code = exit_status.code or 0
    if len(results) != 1 or (code and results[0]["passed"]):
        raise RuntimeError("incomplete Django test run")
    return results[0]


if __name__ == "__main__":
    import contextlib
    # Leave stdout machine-readable. Django and unittest also write to stderr.
    with contextlib.redirect_stdout(sys.stderr):
        result = observe(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3])
    print(json.dumps(result))
