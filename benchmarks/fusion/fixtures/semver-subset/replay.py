"""Check archived semver artifacts using a local Git clone, Python 3.12+ and Node."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
SOURCE = 'ranges/subset.js'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repository', type=Path)
    parser.add_argument('--feedback', action='store_true', help='also reconstruct the counterexample repairs and three-way merges')
    args = parser.parse_args()
    report = json.loads((HERE / 'results.json').read_bytes())
    env = {**os.environ, 'GIT_NO_LAZY_FETCH': '1'}
    git = ['git', '-C', str(args.repository.resolve())]
    archive = subprocess.check_output([*git, 'archive', report['parent']], env=env)
    reference = subprocess.check_output([*git, 'show', report['reference'] + ':' + SOURCE], env=env)

    with tempfile.TemporaryDirectory(prefix='fusion-semver-subset-') as tmp:
        root = Path(tmp)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tree:
            tree.extractall(root, filter='data')
        target = root / SOURCE
        parent = target.read_bytes()
        if digest(parent) != report['controls']['parent'] or digest(reference) != report['controls']['reference']:
            raise ValueError('upstream source digest differs')

        sources = {}
        for artifact in report['artifacts']:
            target.write_bytes(parent)
            if artifact['kind'] == 'reference':
                target.write_bytes(reference)
            elif artifact['kind'] == 'patch':
                patch = HERE / artifact['patch']
                subprocess.run(['git', 'apply', '--unidiff-zero', '--whitespace=nowarn', str(patch)], cwd=root, env=env, check=True)
            if digest(target.read_bytes()) != artifact['sha256']:
                raise ValueError('candidate digest differs for ' + artifact['id'])
            output = subprocess.check_output(['node', str(HERE / 'probe.cjs'), str(root)],
                cwd=root, env={'PATH': os.environ['PATH']}, timeout=45)
            if json.loads(output) != artifact['behavior']:
                raise ValueError('behavior differs for ' + artifact['id'])
            if args.feedback:
                sources[artifact['id']] = target.read_bytes()
            print(artifact['id'], 'verified')
        if args.feedback:
            from feedback.replay import check_feedback
            check_feedback(root, target, sources, report, env)
    print(len(report['artifacts']), 'distinct source files verified')


if __name__ == '__main__':
    main()
