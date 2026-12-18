"""Project the pinned Nebius July Parquet shards into a small offline replay input."""

import argparse
import csv
import hashlib
import json
import sys
from decimal import Decimal
from pathlib import Path

import pyarrow.parquet as pq

SHARDS = (
    '9f6f2b18a795380c67ce35f13a4a3a4885f96dd4f4f7241b39c690deeb2438fe',
    '1f14cadb6fd6dc0b1cd11624d666b520998494f56ab763a0ab7287a69839c9ca',
    '87da2f64f7257560af6cffa00e437f36560d8b22e4d551d713617cd3f7fa1cf6',
    '97bea838e0ea9f553abc852ce7d00dfc17de93ddab21e75e51a7f0200f1466e2',
    'fc1dfef9e95b453c0a0fe96b745c66200623ca0a4365053f0bc42e698ce20284',
    'cd6d4e2b9a69a93f1744e050da4a307b3f4861112b9e70f8514b8b57f6cc7f92',
    '8e6f5f0c16def9a04a156b79aa78bf9f827d525be362b13c066e0458a9f2d9ad',
    'c417597e69b38e054963581b5d1e707b55007ab732fec979cda26ff5b8382697',
    '555969d3cc01037da83408a47846443f3dcc60fbb9d3d455f739aec3aec99bb3',
)
CONFIGS = {'opus-5': ('claude-opus-5', None), 'gpt-5.6-sol': ('gpt-5.6-sol', 'medium')}
FIELDS = ('issue', 'config', 'index', 'patch', 'resolved', 'matched', 'inner_retry', 'seconds', 'usd')


def project(row):
    config = row['agent_config_id']
    issue, index = row['instance_id'], row['run_index']
    trace = json.loads(row['trajectory'], parse_float=Decimal)
    evaluation, run, usage = (trace[k] for k in ('evaluation', 'run', 'usage'))
    if ((row['canonical_model'], row['reasoning_effort']) != CONFIGS[config]
            or row['scaffold'] != 'swelike' or trace['participant']['key'] != config
            or trace['trajectory_id'] != row['trajectory_id'] or trace['instance_id'] != issue
            or run['index'] != index or run['attempt'] != 'canonical'):
        raise ValueError('unexpected trajectory identity or configuration')
    matched = evaluation['evaluation_matches_selected']
    if type(matched) is not bool or row['resolved'] not in (0, 1) or (matched and evaluation['resolved'] != row['resolved']):
        raise ValueError('inconsistent evaluation label')
    patch = row['model_patch']
    fingerprint = 'null' if patch is None else hashlib.sha256(patch.encode('utf-8')).hexdigest()
    return issue, config, index, fingerprint, int(row['resolved']), int(matched), run['retry_number'], usage['wall_time_seconds'], usage['cost_usd']


def verified_batches(directory, columns, *, shards=SHARDS):
    for number, checksum in enumerate(shards):
        shard = directory / f'train-{number:05}-of-{len(shards):05}.parquet'
        with shard.open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != checksum:
                raise ValueError(f'unexpected bytes in {shard.name}')
            source.seek(0)
            yield from pq.ParquetFile(source).iter_batches(columns=columns, batch_size=50)


def collect(directory):
    rows = []
    columns = ['agent_config_id', 'trajectory_id', 'instance_id', 'run_index', 'scaffold', 'canonical_model',
               'reasoning_effort', 'resolved', 'model_patch', 'trajectory']
    for batch in verified_batches(directory, columns):
        for i, config in enumerate(batch.column('agent_config_id').to_pylist()):
            if config in CONFIGS:
                rows.append(project({k: batch.column(k)[i].as_py() for k in columns}))
    return sorted(rows)


def collect_issues(directory):
    rows = {}
    for batch in verified_batches(directory, ['agent_config_id', 'instance_id', 'repo', 'programming_language']):
        for r in batch.to_pylist():
            if r['agent_config_id'] in CONFIGS:
                meta = (r['repo'], r['programming_language'])
                if rows.setdefault(r['instance_id'], meta) != meta:
                    raise ValueError('conflicting issue metadata')
    return [(i, *meta) for i, meta in sorted(rows.items())]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--issues', action='store_true', help='project issue IDs, repository and language only')
    args = parser.parse_args()
    rows = collect_issues(args.directory) if args.issues else collect(args.directory)
    writer = csv.writer(sys.stdout, lineterminator='\n')
    writer.writerow(('issue', 'repo', 'language') if args.issues else FIELDS)
    writer.writerows(rows)
