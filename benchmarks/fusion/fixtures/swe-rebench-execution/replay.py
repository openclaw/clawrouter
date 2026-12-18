"""Score sealed execution choices against matched trajectory grades."""
import argparse
import csv
import json
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

DIRECTORY = Path(__file__).parent


def replay(decisions, grades):
    candidates = {}
    for row in grades:
        key = row['issue'], row['model'], int(row['draw'])
        if key in candidates or key[1] not in ('opus', 'sol') or key[2] not in range(5) or row['solved'] not in ('0', '1'):
            raise ValueError('invalid or duplicate grade')
        candidates[key] = row['patch'], int(row['solved'])
    seen = set()
    summaries = defaultdict(Counter)
    for row in decisions:
        issue, draw, arm = row['issue'], row['draw'], row['arm']
        key = issue, draw, arm
        if (key in seen or arm not in ('same', 'mixed') or draw not in range(5) or row['peerDraw'] != (draw + 1) % 5
                or row['selected'] not in ('primary', 'peer')):
            raise ValueError('invalid or duplicate decision')
        seen.add(key)
        primary_hash, primary = candidates[issue, 'opus', draw]
        peer_hash, peer = candidates[issue, 'sol' if arm == 'mixed' else 'opus', row['peerDraw']]
        if (primary_hash, peer_hash) != (row['primarySha256'], row['peerSha256']):
            raise ValueError('decision and grade refer to different patch bytes')
        chosen = peer if row['selected'] == 'peer' else primary
        for panel in (['allDraws', 'drawZero'] if draw == 0 else ['allDraws']):
            summaries[arm, panel].update(pairs=1, primary=primary, peer=peer, selected=chosen, ceiling=max(primary, peer),
                                         decisive=int(row['outcome'] == 'selected'), rescued=int(chosen > primary),
                                         regressed=int(chosen < primary))
    issues = {issue for issue, _, _ in candidates}
    if not issues or seen != {(i, d, a) for i in issues for d in range(5) for a in ('same', 'mixed')}:
        raise ValueError('incomplete comparison grid')
    return [dict(arm=arm, panel=panel, **totals) for (arm, panel), totals in sorted(summaries.items())]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--choices', type=Path, help='previously sealed decisions emitted by select.mjs')
    args = parser.parse_args()
    if args.choices:
        choices = json.loads(args.choices.read_text())
    else:
        choices = json.loads(subprocess.check_output(['node', str(DIRECTORY / 'select.mjs')]))
    with (DIRECTORY / 'grades.csv').open(newline='') as f:
        print(json.dumps(replay(choices, csv.DictReader(f)), indent=2))
