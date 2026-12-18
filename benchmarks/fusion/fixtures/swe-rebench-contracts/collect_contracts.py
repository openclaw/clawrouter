"""Rebuild the Spring issue-contract comparisons from the two pinned source publications."""
import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

import pyarrow.parquet as pq

from issue_contract import compare

TASK_SHA256 = '1497b218db0a8259d22471812f0de12b779c699daf741b930d68bc717636f0bf'
CONFIG = 'swelike-py/claude-opus-5-high-tools-2026'
COLUMNS = ['instance_id', 'trajectory_id', 'agent_config_id', 'run_index', 'trajectory']
FIELDS = ('issue', 'status', 'worker_sha256', 'published_sha256', 'published_without_interface_sha256')


def task_rows(path):
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != TASK_SHA256:
            raise ValueError('unexpected public task table')
        f.seek(0)
        rows = pq.read_table(f, columns=['instance_id', 'problem_statement', 'interface']).to_pylist()
    tasks = {r['instance_id']: r for r in rows}
    if len(tasks) != len(rows):
        raise ValueError('duplicate public issue')
    return tasks


def audit(batches, tasks):
    rows = {}
    for batch in batches:
        for i, config in enumerate(batch.column('agent_config_id').to_pylist()):
            if config != CONFIG or batch.column('run_index')[i].as_py() != 0:
                continue
            issue = batch.column('instance_id')[i].as_py()
            tr = json.loads(batch.column('trajectory')[i].as_py())
            if (issue in rows or tr['instance_id'] != issue or tr['trajectory_id'] != batch.column('trajectory_id')[i].as_py()
                    or tr['participant']['key'] != CONFIG or tr['run']['attempt'] != 'canonical' or tr['run']['index'] != 0):
                raise ValueError('invalid primary identity')
            rows[issue] = compare(tr, tasks[issue]) if issue in tasks else dict(issue=issue, status='task_missing')
    if not rows:
        raise ValueError('no primary issues found')
    return [rows[i] for i in sorted(rows)]


def full_shards(directory, manifest):
    hashes = manifest.read_bytes()
    if hashlib.sha256(hashes).hexdigest() != '9a094d15729f45387ea9f510ea541508a4efc758d017cc1dc26dcbba548ad82b':
        raise ValueError('unexpected Spring digest manifest')
    for i, expected in enumerate(hashes.decode().splitlines()):
        with (directory / f'train-{i:05}-of-00037.parquet').open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != expected:
                raise ValueError('unexpected Spring shard')
            f.seek(0)
            yield from pq.ParquetFile(f).iter_batches(batch_size=50, columns=COLUMNS)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tasks', type=Path)
    parser.add_argument('spring', type=Path)
    parser.add_argument('manifest', type=Path)
    args = parser.parse_args()
    writer = csv.DictWriter(sys.stdout, fieldnames=FIELDS, lineterminator='\n')
    writer.writeheader()
    writer.writerows(audit(full_shards(args.spring, args.manifest), task_rows(args.tasks)))
