"""Replay the React Hook Form selection and optionally qualify both package manifests."""

import argparse
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def scores(study):
    arms = study["variants"]
    counts = {}
    for pair in study["sealed_decisions"]:
        a, b = pair["a"], pair["b"]
        if pair["samePrompt"] != (arms[a]["issue_sha256"] == arms[b]["issue_sha256"]):
            raise ValueError("original issue hash and pairing disagree")
        if not pair["samePrompt"]:
            continue
        key = "Opus + Sol" if b.startswith("S") else "Opus + Opus"
        row = counts.setdefault(
            key, {"pairs": 0, "primary": 0, "browser": 0, "diagnostic": 0}
        )
        row["pairs"] += 1
        row["primary"] += arms[a]["archived_solved"]
        row["browser"] += arms[pair["downstream"]]["archived_solved"]
        original = study["manifest_sha256"]["original"]
        pick = (
            b
            if arms[a]["manifest_sha256"] != original
            and arms[b]["manifest_sha256"] == original
            else a
        )
        row["diagnostic"] += arms[pick]["archived_solved"]
    return counts


def qualify(source, pnpm, study):
    def blob(ref, name):
        return subprocess.check_output(["git", "-C", source, "show", f"{ref}:{name}"])

    manifest = blob(study["base"], "package.json")
    lock = blob(study["base"], "pnpm-lock.yaml")
    if digest(lock) != study["lock_sha256"]:
        raise ValueError("unexpected parent lockfile")
    if (
        blob(study["reference"], "package.json") != manifest
        or blob(study["reference"], "pnpm-lock.yaml") != lock
    ):
        raise ValueError("reference inputs differ from the parent")
    changed = json.loads(manifest)
    if "dependencies" in changed:
        raise ValueError("unexpected existing production dependencies")
    changed["dependencies"] = {"@testing-library/dom": "^10.4.1"}
    states = {
        "original": manifest,
        "changed": (json.dumps(changed, indent=2, ensure_ascii=False) + "\n").encode(),
    }
    if {name: digest(data) for name, data in states.items()} != study[
        "manifest_sha256"
    ]:
        raise ValueError("reconstructed manifest digest mismatch")
    if {a["manifest_sha256"] for a in study["variants"].values()} != set(
        study["manifest_sha256"].values()
    ):
        raise ValueError("unexpected candidate manifest")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        version = subprocess.check_output(
            [pnpm, "--version"], cwd=folder, text=True
        ).strip()
        if version != "9.15.9":
            raise ValueError(f"expected pnpm 9.15.9, found {version}")
        results = {}
        for name, data in states.items():
            path = folder / name
            path.mkdir()
            (path / "package.json").write_bytes(data)
            (path / "pnpm-lock.yaml").write_bytes(lock)
            (path / ".npmrc").write_text("auto-install-peers=true\n")
            run = subprocess.run(
                [
                    pnpm,
                    "install",
                    "--lockfile-only",
                    "--frozen-lockfile",
                    "--offline",
                    "--ignore-scripts",
                ],
                check=False,
                cwd=path,
                env={**os.environ, "CI": "true"},
                text=True,
                capture_output=True,
                timeout=60,
            )
            logs = run.stdout + run.stderr
            if name == "original" and run.returncode == 0:
                results[name] = "accepted"
            elif (
                name == "changed"
                and run.returncode != 0
                and "ERR_PNPM_OUTDATED_LOCKFILE" in logs
                and "@testing-library/dom" in logs
            ):
                results[name] = "outdated lockfile"
            else:
                raise RuntimeError(f"unexpected pnpm result for {name}: {logs[-1000:]}")
            if (path / "pnpm-lock.yaml").read_bytes() != lock:
                raise ValueError("frozen validation changed the lockfile")
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        help="local upstream Git repository containing both pinned commits",
    )
    parser.add_argument(
        "--pnpm", default="pnpm", help="pnpm 9.15.9 executable for native validation"
    )
    args = parser.parse_args()
    study = json.loads((HERE / "study.json").read_bytes())
    report = {"recordedMatchedDraws": scores(study)}
    if args.source is not None:
        # Resolve user-provided relative paths before changing the command's cwd.
        pnpm = str(Path(args.pnpm).resolve()) if os.sep in args.pnpm else args.pnpm
        report["nativeManifestValidation"] = qualify(args.source.resolve(), pnpm, study)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
