"""Evaluate a test-evidence escalation gate on matched frontier attempts."""
import csv
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from patch_ballots import full_scope, selections
from replay import GPT, OPUS, load_runs

DIRECTORY = Path(__file__).parent
EVIDENCE = ('pass', 'unconfirmed', 'no_run')


@dataclass(frozen=True)
class Attempt:
    repo: str
    evidence: str
    primary: int
    peer: int


def load_grid(rows):
    grids = defaultdict(dict)
    repos = {}
    for row in rows:
        key = row['cohort'], row['issue']
        index = int(row['index'])
        if (key[0] not in ('july', 'spring') or not key[1] or not row['repo']
                or repos.setdefault(key, row['repo']) != row['repo']
                or index not in range(5) or index in grids[key]):
            raise ValueError('invalid or duplicate issue draw')
        evidence, primary, peer = (row[k] for k in ('last_test', 'primary', 'peer'))
        if evidence not in ('', *EVIDENCE) or any(g not in ('', '0', '1') for g in (primary, peer)):
            raise ValueError('invalid evidence or grade')
        grids[key][index] = Attempt(row['repo'], evidence, int(primary), int(peer)) if all((evidence, primary, peer)) else None
    complete = {key: grid for key, grid in grids.items() if len(grid) == 5 and all(grid.values())}
    return complete, repos


def score(grids, draw, arm):
    """Peer generation is decided solely from the primary draw's observable test result."""
    if arm not in ('mixed', 'same') or draw not in range(5):
        raise ValueError('unknown arm or draw')
    totals = dict.fromkeys(('issues', *EVIDENCE, 'primary', 'peer', 'requested', 'falseReassurance',
                            'rescuesAvailable', 'rescuesRequested', 'directRegressions', 'directSwitch',
                            'alwaysCeiling', 'gateCeiling'), 0)
    for grid in grids.values():
        first, retry = grid[draw], grid[(draw + 1) % 5]
        primary, peer = first.primary, retry.peer if arm == 'mixed' else retry.primary
        request = first.evidence != 'pass'
        totals['issues'] += 1
        totals[first.evidence] += 1
        totals['primary'] += primary
        totals['peer'] += peer
        totals['requested'] += request
        totals['falseReassurance'] += not request and not primary
        totals['rescuesAvailable'] += peer > primary
        totals['rescuesRequested'] += request and peer > primary
        totals['directRegressions'] += request and primary > peer
        totals['directSwitch'] += peer if request else primary
        totals['alwaysCeiling'] += max(primary, peer)
        totals['gateCeiling'] += max(primary, peer) if request else primary
    n = totals['issues']
    totals['randomExpectedRescues'] = totals['requested'] * totals['rescuesAvailable'] / n if n else 0
    return totals


def july_panel(grid, runs, votes, scope):
    baseline = full_scope(votes, runs, scope)
    used = {v['issue']: v for v in votes if v['study'] in ('discordance', 'completion')}
    selected = rescues = regressions = requested = 0
    always = {}
    for issue in scope:
        first, second = grid['july', issue][0], grid['july', issue][1]
        if (first.primary, second.peer) != (runs[issue][OPUS, 0].solved, runs[issue][GPT, 1].solved):
            raise ValueError('July grades disagree with pinned ballot archive')
        request = first.evidence != 'pass'
        requested += request
        chosen = first.primary
        if first.primary != second.peer:
            v = used[issue]
            if selections(v['first_a'], v['first_vote'], v['reverse_vote'])[3] == 'peer':
                chosen = second.peer
        always[issue] = chosen
        if not request:
            chosen = first.primary
        selected += chosen
        rescues += chosen > first.primary
        regressions += chosen < first.primary
    summary = dict(issues=len(scope), primary=baseline['soloPrimary'], alwaysSelected=baseline['selected'],
                gateSelected=selected, requests=requested, rescued=rescues, regressed=regressions)
    return summary, always


def observed_spring(grids, ballots, candidates):
    hashes = {}
    for row in candidates:
        issue, model, draw = row['issue'], row['config'], int(row['index'])
        key = issue, model, draw
        if (key in hashes or (model, draw) not in ((OPUS, 0), (OPUS, 1), (GPT, 1))
                or not re.fullmatch(r'[0-9a-f]{64}', row['patch'])):
            raise ValueError('invalid panel candidate')
        attempt = grids['spring', issue][draw]
        if str(attempt.primary if model == OPUS else attempt.peer) != row['solved']:
            raise ValueError('panel grade disagrees with trajectory projection')
        hashes[key] = row['patch']

    seen = set()
    totals = defaultdict(Counter)
    for row in ballots:
        issue, arm = row['issue'], row['arm']
        if (issue, arm) in seen or arm not in ('mixed', 'same') or row['first_a'] not in ('primary', 'peer'):
            raise ValueError('invalid Spring comparison')
        seen.add((issue, arm))
        expected = hashes[issue, OPUS, 0], hashes[issue, GPT if arm == 'mixed' else OPUS, 1]
        if expected != (row['primary_sha256'], row['peer_sha256']):
            raise ValueError('ballot candidates differ from scored patches')
        first, reverse = row['first_vote'], row['reverse_vote']
        identity, _, _, selected = selections(row['first_a'], first or 'abstain', reverse or 'abstain')
        if bool(first) != (expected[0] != expected[1]) or bool(reverse) != (identity == 'peer'):
            raise ValueError('ballot sequence disagrees with conditional dispatch')
        raw_costs = row['first_cost_micros'], row['reverse_cost_micros']
        if any(bool(v) != bool(c) or (c and int(c) < 0) for v, c in zip((first, reverse), raw_costs)):
            raise ValueError('missing or unexpected judge cost')
        cost = sum(int(c or 0) for c in raw_costs)
        calls = int(bool(first)) + int(bool(reverse))
        base, retry = grids['spring', issue][0], grids['spring', issue][1]
        peer = retry.peer if arm == 'mixed' else retry.primary
        chosen = base.primary if selected == 'primary' else peer
        request = base.evidence != 'pass'
        totals[arm].update(issues=1, primary=base.primary, peer=peer, selected=chosen, ceiling=max(base.primary, peer),
                           rescued=int(chosen > base.primary), regressed=int(chosen < base.primary),
                           judgeCalls=calls, judgeMicros=cost, requested=int(request),
                           gatedSelected=chosen if request else base.primary, gatedCalls=calls if request else 0,
                           gatedMicros=cost if request else 0)
    issues = {i for i, _, _ in hashes}
    if not issues or len(hashes) != 3 * len(issues) or seen != {(i, arm) for i in issues for arm in ('mixed', 'same')}:
        raise ValueError('incomplete matched panel')
    return dict(totals)


def fable_comparison(rows, scope, chosen):
    comparisons = {}
    for r in rows:
        key = r['issue'], int(r['index'])
        if key[0] not in scope or key[1] not in range(5) or key in comparisons or r['solved'] not in ('0', '1'):
            raise ValueError('invalid Fable draw')
        comparisons[key] = int(r['solved'])
    if len(comparisons) != len(scope) * 5:
        raise ValueError('incomplete Fable comparison')
    return [dict(draw=d, fable=sum(comparisons[i, d] for i in scope),
                 fusionOnly=sum(chosen[i] > comparisons[i, d] for i in scope),
                 fableOnly=sum(comparisons[i, d] > chosen[i] for i in scope)) for d in range(5)]


def read_rows(name):
    with (DIRECTORY / name).open(newline='') as f:
        return list(csv.DictReader(f))


def report():
    grids, repos = load_grid(read_rows('runner-evidence.csv'))
    july = {i.removesuffix('_interface') for c, i in repos if c == 'july'}
    owners = {r.split('/')[0].casefold() for (c, _), r in repos.items() if c == 'july'}
    filters = {
        'july': lambda c, i, r: c == 'july',
        'spring': lambda c, i, r: c == 'spring',
        'springNewIssues': lambda c, i, r: c == 'spring' and i.removesuffix('_interface') not in july,
        'springNewOwners': lambda c, i, r: c == 'spring' and i.removesuffix('_interface') not in july
                                   and r.split('/')[0].casefold() not in owners,
    }
    result = {}
    for name, keep in filters.items():
        keys = [k for k, r in repos.items() if keep(*k, r)]
        subset = {k: grids[k] for k in keys if k in grids}
        result[name] = dict(sourceIssues=len(keys), excluded=len(keys) - len(subset),
                            repositories=len({repos[k].casefold() for k in subset}),
                            rotations={arm: [score(subset, d, arm) for d in range(5)] for arm in ('mixed', 'same')})
    votes = read_rows('frontier-ballots.csv')
    runs, _ = load_runs(DIRECTORY / 'runs.csv')
    scope = (DIRECTORY / 'frontier-diagnostic-scope.txt').read_text().splitlines()
    result['publishedJulyPanel'], choices = july_panel(grids, runs, votes, scope)
    result['fableJulySolo'] = fable_comparison(read_rows('fable-scope.csv'), scope, choices)
    result['observedSpringPanel'] = observed_spring(grids, read_rows('spring-ballots.csv'), read_rows('spring-candidates.csv'))
    return result


if __name__ == '__main__':
    print(json.dumps(report(), indent=2))
