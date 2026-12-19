"""Replay optional-field transitions on real CPU BERT outputs from captured patches."""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SUBJECT = Path("src/transformers/utils/generic.py")


def observe(repo):
    sys.path.insert(0, str(repo / "src"))
    import torch
    import transformers
    from transformers import BertConfig, BertModel

    if not Path(transformers.__file__).resolve().is_relative_to(repo / "src"):
        raise RuntimeError("the interpreter imported a different Transformers checkout")
    torch.set_num_threads(1)
    assignment, transitions, hidden_digests = {}, {}, {}
    with torch.inference_mode():
        for has_pool in (False, True):
            torch.manual_seed(20261219)
            config = BertConfig(
                vocab_size=64,
                hidden_size=16,
                num_hidden_layers=1,
                num_attention_heads=2,
                intermediate_size=32,
                hidden_dropout_prob=0.0,
                attention_probs_dropout_prob=0.0,
            )
            model = BertModel(config, add_pooling_layer=has_pool).cpu().eval()
            for length in (8,) if has_pool else (1, 8, 32):
                ids = torch.arange(2 * length).reshape(2, length)
                out = model(
                    input_ids=ids, attention_mask=torch.ones_like(ids), return_dict=True
                )
                hidden = out.last_hidden_state
                assert tuple(hidden.shape) == (2, length, 16)
                key = f"{has_pool}/{length}"
                hidden_digests[key] = hashlib.sha256(
                    hidden.contiguous().numpy().tobytes()
                ).hexdigest()
                value = hidden[:, 0, :]
                if not has_pool:
                    out.pooler_output = value
                    assignment[str(length)] = (
                        "pooler_output" in out
                        and torch.equal(out["pooler_output"], value)
                        and torch.equal(out.to_tuple()[1], value)
                    )
                if length == 8:
                    started = (
                        "pooler_output" in out
                        and out.pooler_output is not None
                        and torch.equal(out["pooler_output"], out.pooler_output)
                    )
                    out.pooler_output = None
                    cleared = (
                        out.pooler_output is None
                        and tuple(out.keys()) == ("last_hidden_state",)
                        and len(out.to_tuple()) == 1
                        and out[0] is hidden
                    )
                    out.pooler_output = value
                    restored = (
                        "pooler_output" in out
                        and len(out.to_tuple()) == 2
                        and out[1] is value
                        and out["pooler_output"] is out.pooler_output
                    )
                    transitions["pooled" if has_pool else "unpooled"] = {
                        "started": started,
                        "cleared": cleared,
                        "restored": restored,
                    }
    return {"assignment": assignment, "transitions": transitions}, hidden_digests


def require_digest(path, expected):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError(f"unexpected digest for {path.name}")


def run(archive, patch_file):
    fixture = json.loads((HERE / "forward.json").read_bytes())
    require_digest(archive, fixture["archive_sha256"])
    require_digest(patch_file, fixture["patches_sha256"])
    patches = json.loads(patch_file.read_bytes())
    if set(patches) != set(fixture["programs"]):
        raise ValueError("patch roster differs from recorded programs")
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        with tarfile.open(archive) as tar:
            tar.extractall(root / "source", filter="data")
        (repo,) = (root / "source").iterdir()
        original = (repo / SUBJECT).read_bytes()
        baseline = None
        for actor, expected in fixture["programs"].items():
            (repo / SUBJECT).write_bytes(original)
            if patches[actor]:
                subprocess.run(
                    [
                        "git",
                        "apply",
                        "--no-index",
                        "--whitespace=nowarn",
                        "--include=" + str(SUBJECT),
                        "-",
                    ],
                    input=patches[actor],
                    text=True,
                    cwd=repo,
                    check=True,
                )
            home = root / actor
            home.mkdir()
            env = {
                "HOME": str(home),
                "TMPDIR": str(home),
                "HF_HOME": str(home),
                "HF_HUB_OFFLINE": "1",
                "OMP_NUM_THREADS": "1",
                "OPENBLAS_NUM_THREADS": "1",
                "PATH": os.pathsep.join((str(Path(sys.executable).parent), os.defpath)),
                "LANG": "C.UTF-8",
            }
            capture = subprocess.run(
                [sys.executable, "-I", "-B", __file__, "--observe", str(repo)],
                cwd=repo,
                env=env,
                check=True,
                stdout=subprocess.PIPE,
                text=True,
                timeout=120,
            )
            result, hidden = json.loads(capture.stdout)
            if baseline is None:
                baseline = hidden
            if hidden != baseline or result != expected:
                raise ValueError(
                    f"{actor}: hidden states or output views differ from expected"
                )
            print(actor, json.dumps(result, sort_keys=True), flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--observe":
        print(json.dumps(observe(Path(sys.argv[2]).resolve())))
    else:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument("archive", type=Path)
        parser.add_argument(
            "--patches",
            type=Path,
            default=HERE.parent / "swe-rebench-transformers-output" / "patches.json",
        )
        args = parser.parse_args()
        run(args.archive, args.patches)
