"""Run the two release test modules and resolve their whitespace-truncated dataset labels."""
import json
from pathlib import Path
import sys


def grade(checkout, labels):
    sys.path.insert(0, str(checkout))
    import pytest
    import unyt

    if Path(unyt.__file__).resolve() != checkout / "unyt/__init__.py":
        raise ValueError("unexpected unyt source")

    events = {}

    class Recorder:
        def pytest_runtest_logreport(self, report):
            if report.when == "call" or report.outcome != "passed":
                outcome = "expected_failure" if hasattr(report, "wasxfail") else report.outcome
                events.setdefault(report.nodeid, []).append(outcome)

    modules = sorted({node.split("::")[0] for group in labels for node in group})
    status = pytest.main(
        ["-o", "addopts=", "--no-header", "-q", "--tb=line", "--color=no", "-p", "no:cacheprovider",
         "-W", "ignore::DeprecationWarning", *modules], plugins=[Recorder()],
    )
    if status not in (pytest.ExitCode.OK, pytest.ExitCode.TESTS_FAILED):
        raise RuntimeError(f"pytest did not finish the release run ({status})")
    result = []
    for group in labels:
        passes = matched = 0
        for label in group:
            # A dataset label can cover several parametrizations whose IDs contain spaces.
            outcomes = [outcome for node, outcome in events.items() if node.split()[0] == label]
            if not outcomes:
                raise ValueError(f"missing released label {label!r}")
            matched += len(outcomes)
            passes += all(outcome == ["passed"] for outcome in outcomes)
        result.append({"passed_labels": passes, "labels": len(group), "matched_nodes": matched})
    return result


if __name__ == "__main__":
    row = json.loads(Path(sys.argv[1]).read_text())
    result = grade(Path.cwd(), [row["FAIL_TO_PASS"], row["PASS_TO_PASS"]])
    Path(sys.argv[2]).write_text(json.dumps(result))
