"""Compare same-model and cross-provider attempts on matched SWE-rebench issues."""

import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

OPUS = 'opus-5'
GPT = 'gpt-5.6-sol'
EMPTY = {'null', hashlib.sha256(b'').hexdigest()}


@dataclass(frozen=True)
class Run:
    patch: str
    solved: bool
    seconds: Decimal
    inner_retry: int


def load_runs(path):
    issues = defaultdict(dict)
    excluded = set()
    with path.open(newline='') as source:
        for row in csv.DictReader(source):
            issue = row['issue']
            key = row['config'], int(row['index'])
            if key in issues[issue] or key[0] not in {OPUS, GPT} or key[1] not in range(5):
                raise ValueError('unexpected or duplicate attempt')
            if row['patch'] != 'null' and not re.fullmatch('[0-9a-f]{64}', row['patch']):
                raise ValueError('invalid patch fingerprint')
            if row['matched'] not in {'0', '1'} or row['resolved'] not in {'0', '1'}:
                raise ValueError('invalid grade')
            if row['usd']:
                raise ValueError('unexpected charge in the pinned archive')
            if row['matched'] == '0':
                excluded.add(issue)
            seconds, retries = Decimal(row['seconds']), int(row['inner_retry'])
            if not seconds.is_finite() or seconds < 0 or retries < 0:
                raise ValueError('invalid usage')
            issues[issue][key] = Run(row['patch'], row['resolved'] == '1', seconds, retries)
    excluded.update(issue for issue, runs in issues.items() if len(runs) != 10)
    return {i: v for i, v in issues.items() if i not in excluded}, sorted(excluded)


class Score:
    def __init__(self):
        self.resolved = self.rescued = self.regressed = 0
        self.calls = 0
        self.recorded_seconds = Decimal(0)

    def add(self, choice, baseline, attempts):
        self.resolved += choice.solved
        self.rescued += choice.solved and not baseline.solved
        self.regressed += baseline.solved and not choice.solved
        self.calls += len(attempts)
        self.recorded_seconds += sum(r.seconds for r in attempts)


def compare(issues, indices, peer_model):
    solo, retry, agreement, third_solo = (Score() for _ in range(4))
    triggers = early = ceiling = 0
    triggered_issues, agreed_issues = set(), set()
    for issue, runs in issues.items():
        for i in indices:
            first = runs[OPUS, i]
            peer = runs[peer_model, (i + 1) % 5]
            third = runs[OPUS, (i + 2) % 5]
            empty = first.patch in EMPTY
            same = not empty and first.patch == peer.patch
            solo.add(first, first, [first])
            third_solo.add(third, third, [third])
            if empty:
                triggers += 1
                triggered_issues.add(issue)
                retry.add(peer, first, [first, peer])
            else:
                retry.add(first, first, [first])
            if same:
                early += 1
                agreed_issues.add(issue)
                agreement.add(first, third, [first, peer])
            else:
                agreement.add(third, third, [first, peer, third])
            ceiling += first.solved or peer.solved
    return {'primary': vars(solo), 'thirdOnly': vars(third_solo), 'emptyRetry': vars(retry),
            'triggers': triggers, 'distinctTriggeredIssues': len(triggered_issues),
            'agreement': vars(agreement), 'earlyExits': early, 'distinctEarlyExitIssues': len(agreed_issues),
            'twoAttemptOracle': ceiling}


def report(issues, excluded):
    inner = {m: dict(sorted(Counter(run.inner_retry for rows in issues.values()
                                   for (model, _), run in rows.items() if model == m).items())) for m in (OPUS, GPT)}
    return {'issues': len(issues), 'excluded': excluded, 'innerRetryNumbers': inner,
            'fixed': {m: compare(issues, [0], m) for m in (OPUS, GPT)},
            'rotations': {m: compare(issues, range(5), m) for m in (OPUS, GPT)}}


def load_snapshot():
    snapshot = Path(__file__).with_name('runs.csv')
    if hashlib.sha256(snapshot.read_bytes()).hexdigest() != '0978f861523ad59b621b9fce685fdc8e801368c1c4a8caa622168fdfcbf5af39':
        raise ValueError('unexpected July snapshot')
    return load_runs(snapshot)


if __name__ == '__main__':
    print(json.dumps(report(*load_snapshot()), indent=2, default=str))
