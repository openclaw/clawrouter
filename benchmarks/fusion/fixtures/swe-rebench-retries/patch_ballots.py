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


def opposite(position):
    if position not in POSITIONS:
        raise ValueError('invalid patch identity')
    return 'peer' if position == 'primary' else 'primary'


def vote_identity(slot_a, vote):
    other = opposite(slot_a)
    if vote not in VOTES:
        raise ValueError('invalid patch vote')
    return {'A': slot_a, 'B': other, 'abstain': None}[vote]


def selections(first_a, first_vote, reverse_vote):
    first = vote_identity(first_a, first_vote)
    reverse = vote_identity(opposite(first_a), reverse_vote)
    agreed = first is not None and first == reverse
    return first, reverse, agreed, first if agreed else 'primary'


def next_action(first_a, first_vote):
    return 'reverse' if vote_identity(first_a, first_vote) == 'peer' else 'primary'


def judge_pair(primary, peer, *, first_a, judge):
    """Call judge(A, B) once, then in reverse only if its first vote favors the peer."""
    second_a = opposite(first_a)
    patches = {'primary': primary, 'peer': peer}
    first_vote = judge(patches[first_a], patches[second_a])
    if next_action(first_a, first_vote) == 'primary':
        return 'primary'
    reverse_vote = judge(patches[second_a], patches[first_a])
    return selections(first_a, first_vote, reverse_vote)[3]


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
        reverse_needed = next_action(row['first_a'], row['first_vote']) == 'reverse'
        groups[study, arm].update(
            issues=1, candidates=2, judgeCalls=2, judgeMicros=sum(costs),
            conditionalJudgeCalls=1 + int(reverse_needed),
            conditionalJudgeMicros=costs[0] + (costs[1] if reverse_needed else 0),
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


def full_scope(rows, runs, scope):
    """Score a frozen scope with recorded judgements only where either choice changes the grade."""
    issues = set(scope)
    if not issues or len(issues) != len(scope) or not issues <= runs.keys():
        raise ValueError('invalid scope')
    votes = [r for r in rows if r['study'] in ('discordance', 'completion')]
    voted = {r['issue'] for r in votes}
    primary = {i: runs[i][OPUS, 0].solved for i in issues}
    peer = {i: runs[i][GPT, 1].solved for i in issues}
    different = {i for i in issues if primary[i] != peer[i]}
    if voted != different or len(votes) != len(voted) or any(r['arm'] != 'mixed' for r in votes):
        raise ValueError('expected one mixed ballot for every discordant issue')
    summaries = replay_ballots(votes, runs) if votes else []
    fixed = sum(primary[i] for i in issues - different)
    return {
        'issues': len(issues), 'gradeInvariant': len(issues) - len(different),
        'invariantPasses': fixed, 'judgedPairs': len(votes), 'judgeCalls': 2 * len(votes),
        'soloPrimary': sum(primary.values()), 'soloPeer': sum(peer.values()),
        'selected': fixed + sum(g['selected'] for g in summaries), 'oracle': fixed + len(different),
        'rescued': sum(g['rescued'] for g in summaries), 'regressed': sum(g['regressed'] for g in summaries),
        'judgeMicrosOnDiscordances': sum(g['judgeMicros'] for g in summaries),
        'conditionalJudgeCallsOnDiscordances': sum(g['conditionalJudgeCalls'] for g in summaries),
        'conditionalJudgeMicrosOnDiscordances': sum(g['conditionalJudgeMicros'] for g in summaries),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    select = commands.add_parser('select', help='return primary or peer from opposite-order judgments')
    select.add_argument('first_a', choices=POSITIONS, help='which patch was A in the first presentation')
    select.add_argument('first_vote', choices=VOTES)
    select.add_argument('reverse_vote', choices=VOTES)
    step = commands.add_parser('next', help='keep the primary or request a reversed vote')
    step.add_argument('first_a', choices=POSITIONS)
    step.add_argument('first_vote', choices=VOTES)
    commands.add_parser('replay', help='score the recorded votes against the archived patch grades')
    commands.add_parser('scope', help='score all scope-eligible issues using the complete discordant ballots')
    args = parser.parse_args()
    if args.command == 'select':
        print(selections(args.first_a, args.first_vote, args.reverse_vote)[3])
    elif args.command == 'next':
        print(next_action(args.first_a, args.first_vote))
    else:
        runs, excluded = load_runs(DIRECTORY / 'runs.csv')
        if excluded:
            raise ValueError('incomplete pinned archive')
        with (DIRECTORY / 'frontier-ballots.csv').open(newline='') as source:
            rows = list(csv.DictReader(source))
        if args.command == 'scope':
            scope = (DIRECTORY / 'frontier-diagnostic-scope.txt').read_text().splitlines()
            report = full_scope(rows, runs, scope)
        else:
            report = replay_ballots(rows, runs)
        print(json.dumps(report, indent=2))
