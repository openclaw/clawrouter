"""Replay the recorded candidate policies in an isolated copy of the pinned source."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def grade_release(repo, labels):
    # Explicitly enable the project's Ruff checks. Two of the 82 labels are lint nodes.
    boot = (
        'import pathlib,sys;repo=pathlib.Path.cwd();sys.path[:0]=[str(repo),str(repo/"tests")];'
        'import jsonpickle;assert pathlib.Path(jsonpickle.__file__).resolve()==repo/"jsonpickle/__init__.py";'
        'import pytest;sys.exit(pytest.main(sys.argv[1:]))'
    )
    cmd = [sys.executable, '-I', '-B', '-c', boot, '-p', 'pytest_ruff', '--ruff',
           '--no-header', '-rA', '--tb=line', '--color=no', '-p', 'no:cacheprovider',
           '-W', 'ignore::DeprecationWarning', 'tests/handler_test.py', 'tests/object_test.py', 'tests/object_test.py']
    env = {**os.environ, 'PYTEST_DISABLE_PLUGIN_AUTOLOAD': '1', 'PYTEST_ADDOPTS': '',
           'PATH': os.pathsep.join([str(Path(sys.executable).parent), os.environ.get('PATH', '')])}
    result = subprocess.run(cmd, cwd=repo, env=env, capture_output=True, text=True, timeout=120)
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stdout[-1500:] + result.stderr[-1500:])
    outcomes = {}
    for line in result.stdout.splitlines():
        status, _, node = line.partition(' ')
        if status in {'PASSED', 'FAILED'}:
            outcomes[node.split(' - ', 1)[0]] = status
    return [sum(outcomes[node] == 'PASSED' for node in group) for group in labels]


def apply(repo, patch):
    subprocess.run(['git', 'apply', '--no-index', '-'], cwd=repo, text=True, input=patch,
                   check=True, env={**os.environ, 'GIT_CEILING_DIRECTORIES': str(repo.parent)})


def replay(archive, release_row):
    case = json.loads((HERE / 'case.json').read_bytes())
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        with archive.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != case['archiveSha256']:
                raise ValueError('upstream archive digest mismatch')
            stream.seek(0)
            with tarfile.open(fileobj=stream) as source:
                source.extractall(root, filter='data')
        repo = root / ('jsonpickle-' + case['base'])
        outputs = root / 'programs'
        outputs.mkdir()
        result = subprocess.check_output(['node', HERE / 'workflow.mjs', repo, outputs, sys.executable],
                                         text=True, timeout=180)
        policies = json.loads(result)
        if release_row is None:
            return {'policies': policies}
        r = json.loads(release_row.read_bytes())
        labels = [r['FAIL_TO_PASS'], r['PASS_TO_PASS']]
        if (r['instance_id'] != case['instance'] or r['base_commit'] != case['base']
                or digest(r['test_patch'].encode()) != case['testPatchSha256']
                or digest(r['patch'].encode()) != case['referencePatchSha256']
                or digest(json.dumps(labels).encode()) != case['labelSha256']):
            raise ValueError('unexpected released benchmark inputs')
        target = repo / case['file']
        apply(repo, r['test_patch'])
        grades = {}
        cache = {}
        for id_, expected in case['expected'].items():
            if id_ == 'reference':
                continue
            sha = expected['utilSha256']
            if sha not in cache:
                content = (outputs / sha).read_bytes()
                if digest(content) != sha:
                    raise ValueError('materialized module mismatch')
                target.write_bytes(content)
                cache[sha] = grade_release(repo, labels)
            grades[id_] = cache[sha]
        target.write_bytes((outputs / case['expected']['parent']['utilSha256']).read_bytes())
        apply(repo, r['patch'])
        grades['reference'] = grade_release(repo, labels)
        scores = json.loads(subprocess.check_output([sys.executable, '-I', '-B', HERE / 'consumers.py', repo], text=True))
        reference = case['expected']['reference']
        if (sorted(name for name, value in scores['mappings'].items() if value != 'pass') != sorted(reference['failedMappings'])
                or sorted(name for name, value in scores['factories'].items() if value) != sorted(reference['passedFactories'])):
            raise ValueError('reference consumer outcome mismatch')
        if grades != {name: row['released'] for name, row in case['expected'].items()}:
            raise ValueError('released grade mismatch')
        return {'policies': policies, 'released': grades}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--release-row', type=Path)
    args = parser.parse_args()
    print(json.dumps(replay(args.archive, args.release_row), indent=2))
