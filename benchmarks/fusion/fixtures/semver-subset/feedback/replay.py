"""Rebuild complementary drafts and check both three-way merges."""
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent


def run_probe(script, root, env):
    output = subprocess.check_output(['node', str(script), str(root)], cwd=root, env={'PATH': env['PATH']}, timeout=45)
    return json.loads(output)


def check_feedback(root, target, sources, original_report, env):
    report = json.loads((HERE / 'results.json').read_bytes())
    original = {a['id']: a for a in original_report['artifacts']}
    costs = {a['id']: a['costUsdMicros'] for a in original_report['arms']}
    attempts = report['attempts']
    if len(attempts) != report['totalNewCalls'] or sum(a['costUsdMicros'] for a in attempts) != report['totalNewUsdMicros']:
        raise ValueError('physical call totals differ')
    costs.update({a['id']: a['costUsdMicros'] for a in attempts})

    target.write_bytes(sources['parent'])
    node_env = {'PATH': env['PATH']}
    subprocess.run(['node', str(HERE / 'workflow.mjs'), str(root)], cwd=root, env=node_env, check=True, timeout=45)
    target.write_bytes(sources['reference'])
    if run_probe(HERE / 'trace-window.cjs', root, env) != report['sourceWindow']:
        raise ValueError('source window differs from the recorded Node 24 and 26 traces')

    def record(artifact, data):
        if hashlib.sha256(data).hexdigest() != artifact['sha256']:
            raise ValueError('source digest differs for ' + artifact['id'])
        sources[artifact['id']] = data

    for patch in report['patches']:
        target.write_bytes(sources[patch['base']])
        subprocess.run(['git', 'apply', '--unidiff-zero', '--whitespace=nowarn', str(HERE / patch['patch'])],
                       cwd=root, env=env, check=True)
        record(patch, target.read_bytes())

    for merge in report['merges']:
        if len(set(merge['calls'])) != len(merge['calls']) or sum(costs[a] for a in merge['calls']) != merge['pathUsdMicros']:
            raise ValueError('contributing call cost differs for ' + merge['id'])
        paths = []
        for role in ['left', 'base', 'right']:
            path = root / ('fusion-merge-' + role)
            path.write_bytes(sources[merge[role]])
            paths.append(str(path))
        data = subprocess.check_output(['git', 'merge-file', '-p', *paths], cwd=root, env=env)
        record(merge, data)
        target.write_bytes(data)
        if run_probe(HERE.parent / 'probe.cjs', root, env) != original[merge['matchesFunctional']]['behavior']:
            raise ValueError('earlier functional checks differ for ' + merge['id'])

    for artifact, expected in report['checks'].items():
        target.write_bytes(sources[artifact])
        if run_probe(HERE / 'finite.cjs', root, env) != expected:
            raise ValueError('finite-set results differ for ' + artifact)
    for section, script in [('zeroLowerBounds', 'zero-lower.cjs'), ('boundedLiterals', 'bounded-literals.cjs'),
                            ('constrainedUnions', 'constrained-unions.cjs')]:
        for artifact, expected in report[section].items():
            target.write_bytes(sources[artifact])
            if run_probe(HERE / script, root, env) != expected:
                raise ValueError(section + ' differs for ' + artifact)
    attempts = report['constrainedAttempts']
    if sum(a['costUsdMicros'] for a in attempts) != report['constrainedCostUsdMicros']:
        raise ValueError('constrained attempt costs differ')
    for attempt in attempts:
        target.write_bytes(sources[attempt['base']])
        subprocess.run(['git', 'apply', '--unidiff-zero', '--whitespace=nowarn', str(HERE / attempt['patch'])],
                       cwd=root, env=env, check=True)
        record(attempt, target.read_bytes())
        syntax = subprocess.run(['node', '--check', str(target)], cwd=root, env=node_env, capture_output=True, timeout=15)
        if attempt['public'] is None:
            if syntax.returncode != 1 or b'SyntaxError' not in syntax.stderr:
                raise ValueError('expected a syntax failure for ' + attempt['id'])
            continue
        syntax.check_returncode()
        if run_probe(HERE / 'examples.cjs', root, env) != attempt['public']:
            raise ValueError('public examples differ for ' + attempt['id'])
        for name, script in [('extended', 'constrained-unions.cjs'), ('zeroLowerBounds', 'zero-lower.cjs'),
                             ('boundedLiterals', 'bounded-literals.cjs')]:
            if run_probe(HERE / script, root, env)['scores'] != attempt[name]:
                raise ValueError(name + ' differs for ' + attempt['id'])
    print('verified both merges, contributing call costs and', len(report['checks']), 'finite-set results')
