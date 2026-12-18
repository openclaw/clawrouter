"""Project grade provenance and worker test observations from the pinned July and Spring archives."""
import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path
from collect import SHARDS, verified_batches
from replay import GPT, OPUS
from runner_evidence import last_test

DIRECTORY = Path(__file__).parent
SPRING = {'swelike-py/claude-opus-5-high-tools-2026': OPUS, 'swelike-py/gpt-56-sol-medium-tools-2026': GPT}
CONFIGS = {'july': {m: m for m in (OPUS, GPT)}, 'spring': SPRING}
COLUMNS = ['agent_config_id', 'instance_id', 'repo', 'trajectory_id', 'canonical_model',
           'reasoning_effort', 'scaffold', 'run_index', 'resolved', 'trajectory']
FIELDS = ('cohort', 'issue', 'repo', 'index', 'last_test', 'primary', 'peer')


def project(cohort, row):
    config = row['agent_config_id']
    model = CONFIGS[cohort][config]
    trace = json.loads(row['trajectory'])
    scaffold = 'swelike' if cohort == 'july' else 'swelike-py'
    canonical, effort = ('claude-opus-5', None) if model == OPUS else ('gpt-5.6-sol', 'medium')
    run, part, grade = trace['run'], trace['participant'], trace['evaluation']
    if (trace['instance_id'] != row['instance_id'] or trace['repository'] != row['repo']
            or trace['trajectory_id'] != row['trajectory_id'] or part['key'] != config
            or row['scaffold'] != scaffold or row['canonical_model'] != canonical or row['reasoning_effort'] != effort
            or run['attempt'] != 'canonical' or run['index'] != row['run_index'] or run['index'] not in range(5)):
        raise ValueError('unexpected selected trajectory')
    matched = grade['evaluation_matches_selected']
    if type(matched) is not bool or (matched and grade['resolved'] != row['resolved']):
        raise ValueError('inconsistent grading provenance')
    scored = row['resolved'] in (0, 1) and matched
    return (row['instance_id'], row['repo'], run['index'], model,
            int(row['resolved']) if scored else None, last_test(trace['events']) if model == OPUS else None)


def rows(cohort, batches):
    attempts, repos = {}, {}
    for batch in batches:
        for idx, config in enumerate(batch.column('agent_config_id').to_pylist()):
            if config not in CONFIGS[cohort]:
                continue
            issue, repo, draw, model, grade, evidence = project(
                cohort, {name: batch.column(name)[idx].as_py() for name in COLUMNS})
            key = (issue, draw, model)
            if key in attempts or repos.setdefault(issue, repo) != repo:
                raise ValueError('duplicate attempt or inconsistent repository')
            attempts[key] = (grade, evidence)
    for issue, repo in sorted(repos.items()):
        for draw in range(5):
            primary, evidence = attempts.get((issue, draw, OPUS), (None, None))
            peer, _ = attempts.get((issue, draw, GPT), (None, None))
            yield (cohort, issue, repo, draw, evidence, primary, peer)


def panel_candidates(batches, issues):
    candidates = {}
    for batch in batches:
        for i, config in enumerate(batch.column('agent_config_id').to_pylist()):
            issue = batch.column('instance_id')[i].as_py()
            draw = batch.column('run_index')[i].as_py()
            if issue not in issues or config not in SPRING or draw not in ((0, 1) if SPRING[config] == OPUS else (1,)):
                continue
            row = {name: batch.column(name)[i].as_py() for name in COLUMNS}
            _, _, _, model, grade, _ = project('spring', row)
            patch = batch.column('model_patch')[i].as_py()
            key = issue, model, draw
            if grade is None or not patch or key in candidates:
                raise ValueError('missing grade, patch or unique panel identity')
            candidates[key] = hashlib.sha256(patch.encode()).hexdigest(), grade
    if len(candidates) != 3 * len(issues):
        raise ValueError('incomplete panel candidates')
    return [(*key, *values) for key, values in sorted(candidates.items())]


def fable_scope(batches, scope):
    attempts = {}
    for batch in batches:
        for i, config in enumerate(batch.column('agent_config_id').to_pylist()):
            if config != 'fable-5' or batch.column('instance_id')[i].as_py() not in scope:
                continue
            row = {k: batch.column(k)[i].as_py() for k in COLUMNS}
            tr = json.loads(row['trajectory'])
            key = row['instance_id'], row['run_index']
            if (key in attempts or key[1] not in range(5) or row['canonical_model'] != 'claude-fable-5'
                    or row['scaffold'] != 'swelike' or tr['trajectory_id'] != row['trajectory_id']
                    or tr['repository'] != row['repo'] or tr['instance_id'] != key[0] or tr['participant']['key'] != config
                    or tr['run']['attempt'] != 'canonical' or tr['run']['index'] != key[1]
                    or tr['evaluation']['evaluation_matches_selected'] is not True or row['resolved'] not in (0, 1)
                    or tr['evaluation']['resolved'] != row['resolved']):
                raise ValueError('unexpected Fable configuration or unmatched grade')
            attempts[key] = int(row['resolved'])
    if len(attempts) != len(scope) * 5:
        raise ValueError('incomplete Fable panel')
    return [(issue, draw, grade) for (issue, draw), grade in sorted(attempts.items())]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('july', type=Path)
    parser.add_argument('spring', type=Path)
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--fable', action='store_true', help='rebuild the stronger July solo comparison')
    output.add_argument('--panel', action='store_true', help='rebuild the Spring panel candidate fingerprints')
    args = parser.parse_args()
    spring_shards = (DIRECTORY / 'spring-sha256.txt').read_text().splitlines()
    writer = csv.writer(sys.stdout, lineterminator='\n')
    if args.fable:
        scope = set((DIRECTORY / 'frontier-diagnostic-scope.txt').read_text().splitlines())
        writer.writerow(('issue', 'index', 'solved'))
        writer.writerows(fable_scope(verified_batches(args.july, COLUMNS), scope))
        sys.exit(0)
    if args.panel:
        with (DIRECTORY / 'spring-ballots.csv').open(newline='') as f:
            issues = {r['issue'] for r in csv.DictReader(f)}
        writer.writerow(('issue', 'config', 'index', 'patch', 'solved'))
        writer.writerows(panel_candidates(verified_batches(args.spring, COLUMNS + ['model_patch'], shards=spring_shards), issues))
        sys.exit(0)
    writer.writerow(FIELDS)
    for cohort, directory, hashes in [('july', args.july, SHARDS), ('spring', args.spring, spring_shards)]:
        writer.writerows(rows(cohort, verified_batches(directory, COLUMNS, shards=hashes)))
