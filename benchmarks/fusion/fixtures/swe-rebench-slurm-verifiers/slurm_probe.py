"""Exercise SkyPilot's pinned job-state method against a deterministic command runner."""
import argparse
import json
import shlex
import sys
from pathlib import Path

JOB = "421"
REPLIES = {
    "running": (0, " RUNNING\n", ""),
    "pending": (0, "PENDING\n", ""),
    "empty": (0, "\n", ""),
    "badjob": (1, "", "slurm_load_jobs error: Invalid job id specified"),
    "controller": (1, "", "slurm_load_jobs error: Unable to contact slurm controller"),
    "transient": (1, "", "slurm_load_jobs error: Unable to contact slurm controller"),
}
FIXED = ["legacy.running", "modern.empty", "modern.controller"]
FIXED_SIX = FIXED + ["legacy.empty", "modern.badjob", "legacy.controller"]


class Transcript:
    def __init__(self, version, result):
        self.version = version
        self.result = result
        self.calls = []
        self.polls = 0

    def run(self, command, **kwargs):
        argv = shlex.split(command)
        self.calls.append(argv)
        modern = self.version == "modern"
        if argv in (["squeue", "--version"], ["scontrol", "--version"], ["squeue", "-V"]):
            return 0, "slurm " + ("25.05.0" if modern else "20.11.7") + "\n", ""
        if argv == ["squeue", "--help"]:
            return 0, "squeue -h --jobs -o" + (" --only-job-state" if modern else ""), ""
        if not argv or argv[0] != "squeue":
            raise ValueError(f"unsupported command: {argv!r}")
        flags = argv[1:]
        if "--only-job-state" in flags:
            if not modern:
                return 1, "", "squeue: unrecognized option '--only-job-state'\nTry \"squeue --help\" for more information"
            flags.remove("--only-job-state")
        parser = argparse.ArgumentParser(add_help=False, allow_abbrev=False, exit_on_error=False)
        parser.add_argument("-h", "--noheader", action="store_true")
        parser.add_argument("-j", "--jobs")
        parser.add_argument("-o", "--format")
        options, extras = parser.parse_known_args(flags)
        if extras or not options.noheader or options.jobs != JOB or options.format != "%T":
            raise ValueError(f"unqualified query: {argv!r}")
        self.polls += 1
        if self.result == "transient" and self.polls > 1:
            return REPLIES["running"]
        return REPLIES[self.result]


def measure(client_class, command_error, name):
    version, case = name.split(".")
    runner = Transcript(version, case)
    client = client_class(is_inside_slurm_cluster=True)
    client._runner = runner
    try:
        actual = {"state": client.get_job_state(JOB)}
    except command_error as exc:
        actual = {"error": (exc.detailed_reason or "").strip()}
    code, out, error = REPLIES[case]
    expected = {"error": error} if code else {"state": out.strip() or None}
    return {"actual": actual, "expected": expected, "passed": expected == actual, "calls": runner.calls}


def run(checkout):
    root = checkout.resolve()
    sys.path.insert(0, str(root))
    from sky import exceptions
    from sky.adaptors import slurm

    if Path(slurm.__file__).resolve() != root / "sky/adaptors/slurm.py":
        raise RuntimeError("expected the adaptor from the supplied checkout")
    return {name: measure(slurm.SlurmClient, exceptions.CommandError, name) for name in case_ids()}


def case_ids():
    return [f"{version}.{kind}" for version in ("legacy", "modern") for kind in REPLIES]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    args = parser.parse_args()
    print(json.dumps(run(args.checkout), sort_keys=True))
