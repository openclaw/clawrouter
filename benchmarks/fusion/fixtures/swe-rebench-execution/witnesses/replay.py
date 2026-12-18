"""Replay two candidate-conditioned test authorships against the archived patch grades."""
import argparse
import ast
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
# The first pair was shown to the author. Other draws reuse its exact test.
CASES = {
    'zauberzeug__nicegui-5914': ('opus', 'nicegui_refresh.py', '714082ab0e4a961e73f7997427df1c7381ee914e468fca460c45870c63d41515'),
    'tobymao__sqlglot-7457': ('sol', 'sqlglot_forecast.py', 'dafa464bacd9b58490b85ba79f7c19222131cbcfc7a486b7c2d134401a1f9405'),
}
MODELS = ('opus', 'sol')


def index(rows):
    items = {}
    for row in rows:
        if row['issue'] not in CASES:
            continue
        draw = row['draw']
        key = (row['issue'], row['model'], None if draw in ('', None) else int(draw))
        if key in items:
            raise ValueError('duplicate observation or grade')
        items[key] = row
    return items


def select(receipts):
    with (HERE / 'observations.csv').open(newline='') as stream:
        witnesses = index(csv.DictReader(stream))
    base = index(receipts['observations'])
    candidates = {(i, m, d) for i in CASES for m in MODELS for d in range(5)}
    expected = candidates | {(i, 'parent', None) for i in CASES}
    if set(witnesses) != expected or set(base) != expected:
        raise ValueError('incomplete candidate grid')
    for key, w in witnesses.items():
        if w['patch'] != (base[key]['patch'] or '') or not {w['first'], w['second']} <= {'pass', 'fail', 'invalid'}:
            raise ValueError('patch or observation mismatch')

    def usable(key, result):
        w = witnesses[key]
        return w['first'] == w['second'] == result

    def controls(key):
        return all(base[key][c] == ['passed', 'passed'] for c in ('regression', 'preservation'))

    choices = []
    for issue, (peer, filename, digest) in CASES.items():
        source = (HERE / filename).read_text()
        fn, = [n for n in ast.parse(source).body if isinstance(n, ast.AsyncFunctionDef) and n.name == 'probe']
        if hashlib.sha256(ast.get_source_segment(source, fn).encode()).hexdigest() != digest:
            raise ValueError('authored test changed')
        parent = (issue, 'parent', None)
        first, second = (issue, 'opus', 0), (issue, peer, 1)
        separated = any(usable(a, 'pass') and usable(b, 'fail') for a, b in [(first, second), (second, first)])
        admitted = usable(parent, 'fail') and separated and controls(first) and controls(second)
        for model in MODELS:
            for challenger in MODELS:
                for draw in range(5):
                    a, b = (issue, model, draw), (issue, challenger, (draw + 1) % 5)
                    switch = admitted and controls(a) and controls(b) and usable(a, 'fail') and usable(b, 'pass')
                    choices.append({'issue': issue, 'primary': model, 'peer': challenger, 'draw': draw,
                                    'primaryPatch': witnesses[a]['patch'], 'peerPatch': witnesses[b]['patch'],
                                    'admitted': admitted, 'switch': switch})
    return choices


def summarize(choices, rows):
    grades = index(rows)
    totals = {}
    for row in choices:
        issue, primary, peer, draw = (row[k] for k in ('issue', 'primary', 'peer', 'draw'))
        a = grades[issue, primary, draw]
        b = grades[issue, peer, (draw + 1) % 5]
        if (a['patch'], b['patch']) != (row['primaryPatch'], row['peerPatch']):
            raise ValueError('grade refers to different patch bytes')
        if any(g['solved'] not in ('0', '1') for g in (a, b)):
            raise ValueError('invalid grade')
        direct, other = int(a['solved']), int(b['solved'])
        selected = other if row['switch'] else direct
        key = (issue, primary, peer)
        totals.setdefault(key, Counter()).update(pairs=1, primary=direct, selected=selected,
                                                 ceiling=max(direct, other), switched=row['switch'],
                                                 rescued=selected > direct, regressed=selected < direct)
    return [dict(issue=i, primaryModel=a, peerModel=b, **counts) for (i, a, b), counts in sorted(totals.items())]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--score', action='store_true', help='join frozen decisions to official grades')
    parser.add_argument('--baseline', type=Path, default=HERE.parent, help='original execution fixture directory')
    args = parser.parse_args()
    choices = select(json.loads((args.baseline / 'observations.json').read_text()))
    if args.score:
        with (args.baseline / 'grades.csv').open(newline='') as stream:
            print(json.dumps(summarize(choices, csv.DictReader(stream)), indent=2))
    else:
        print(json.dumps(choices, indent=2))
