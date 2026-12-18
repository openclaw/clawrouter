"""Select a patch from two opposite-order votes and replay the recorded frontier studies."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from replay import GPT, OPUS, load_runs

DIRECTORY = Path(__file__).parent
POSITIONS = ('primary', 'peer')
VOTES = ('A', 'B', 'abstain')


def selections(first_a, first_vote, reverse_vote):
    if first_a not in POSITIONS or first_vote not in VOTES or reverse_vote not in VOTES:
        raise ValueError('invalid patch identity or vote')
    other = 'peer' if first_a == 'primary' else 'primary'
    first = {'A': first_a, 'B': other, 'abstain': None}[first_vote]
    reverse = {'A': other, 'B': first_a, 'abstain': None}[reverse_vote]
    agreed = first is not None and first == reverse
    return first, reverse, agreed, first if agreed else 'primary'


def replay_ballots(rows, runs):
    groups = defaultdict(Counter)
    seen = set()
    for row in rows:
        study, issue, arm = (row[k] for k in ('study', 'issue', 'arm'))
        key = (study, issue, arm)
        if not study or key in seen or arm not in ('mixed', 'same') or issue not in runs:
            raise ValueError('invalid or duplicate study pair')
        seen.add(key)
        candidates = runs[issue]
        primary = candidates[OPUS, 0]
        peer = candidates[GPT if arm == 'mixed' else OPUS, 1]
        if (primary.patch, peer.patch) != (row['primary_sha256'], row['peer_sha256']):
            raise ValueError('votes do not match the archived candidate patches')
        first, reverse, agreed, choice = selections(row['first_a'], row['first_vote'], row['reverse_vote'])
        costs = [int(row[k]) for k in ('first_cost_micros', 'reverse_cost_micros')]
        if min(costs) < 0:
            raise ValueError('negative judge cost')
        grades = {'primary': int(primary.solved), 'peer': int(peer.solved)}
        selected = grades[choice]
        groups[study, arm].update(
            issues=1, candidates=2, judgeCalls=2, judgeMicros=sum(costs),
            soloPrimary=grades['primary'], soloPeer=grades['peer'], oracle=max(grades.values()),
            firstOnly=grades[first or 'primary'], reverseOnly=grades[reverse or 'primary'],
            agreed=int(agreed), switched=int(choice == 'peer'), selected=selected,
            abstentions=int(first is None) + int(reverse is None),
            rescued=int(selected > grades['primary']), regressed=int(selected < grades['primary']),
            differentGrades=int(grades['primary'] != grades['peer']),
        )
    if not groups:
        raise ValueError('no recorded pairs')
    return [{'study': study, 'arm': arm, **totals} for (study, arm), totals in sorted(groups.items())]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    select = commands.add_parser('select', help='return primary or peer from opposite-order judgments')
    select.add_argument('first_a', choices=POSITIONS, help='which patch was A in the first presentation')
    select.add_argument('first_vote', choices=VOTES)
    select.add_argument('reverse_vote', choices=VOTES)
    commands.add_parser('replay', help='score the recorded votes against the archived patch grades')
    args = parser.parse_args()
    if args.command == 'select':
        print(selections(args.first_a, args.first_vote, args.reverse_vote)[3])
    else:
        runs, excluded = load_runs(DIRECTORY / 'runs.csv')
        if excluded:
            raise ValueError('incomplete pinned archive')
        with (DIRECTORY / 'frontier-ballots.csv').open(newline='') as source:
            print(json.dumps(replay_ballots(csv.DictReader(source), runs), indent=2))
