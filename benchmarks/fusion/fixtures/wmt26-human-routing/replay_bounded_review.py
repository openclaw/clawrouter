"""Compare conditional review with a dense decision using the same frozen ratings."""
import argparse
from collections import Counter
import json
from pathlib import Path

from bounded_review import reviewed_translation
from opening_judges import read_openings
from prefix_choice import route
from replay import MODELS, paired_interval, project


def evaluate(rows, judge_root, priors, *, precheck_confirmation=False, terra_first=False):
    cohort = {}
    for row in rows:
        if row['dev'] or set(row['answers']) != set(MODELS):
            continue
        item = '_###_'.join(('official', *row['direction'].split('---'), row['doc'], str(row['segment'])))
        if item in cohort:
            raise ValueError('duplicate held-out item identifier')
        cohort[item] = row
    candidates, judges = read_openings(judge_root, cohort)
    primary_scores, secondary_scores = (judges["Terra"], judges["Sol medium"]) if terra_first else (judges["Sol medium"], judges["Terra"])
    counts = Counter()
    outcomes = Counter()
    scored = []
    totals = Counter()
    for item, row in cohort.items():
        keys = [(item, m) for m in MODELS]
        if any(k not in source for k in keys for source in (candidates, *judges.values())):
            continue
        if len({candidates[k][0] for k in keys}) != 1 or any(
                candidates[k][1] != row['answers'][k[1]]['text'] for k in keys):
            raise ValueError('archived candidates differ from the human-rated texts')
        first, other = route(priors, row['direction'])['review']
        def generate(model):
            counts['translations'] += 1
            return item, model
        def score(key):
            counts['primary_scores'] += 1
            return primary_scores[key]
        def confirm(key):
            counts['confirmation_scores'] += 1
            return secondary_scores[key]
        _, winner = reviewed_translation(first, other, generate=generate, judge=score, confirm=confirm,
                                         precheck_confirmation=precheck_confirmation)
        base, peer = (item, first), (item, other)
        primary = primary_scores[peer] - primary_scores[base] >= 10
        secondary = secondary_scores[peer] - secondary_scores[base] >= 10
        expected = other if primary and secondary else first
        if winner != expected:
            raise ValueError('bounded decision differs from dense decision')
        counts['dense_translations'] += 2
        counts['dense_primary_scores'] += 2
        counts['dense_confirmation_scores'] += 2 * primary
        outcomes['switches'] += winner != first
        outcomes['same_decisions'] += 1
        for key, model in [('review', winner), ('route', first)]:
            answer = row['answers'][model]
            totals[key + '_score'] += answer['score']
            outcomes[key + '_major_flags'] += answer['major'] > 0
        scored.append(dict(row, choices={'review': winner, 'route': first}))
    if not scored:
        raise ValueError('no jointly scored held-out items')
    return dict(held_out=len(cohort), matched=len(scored), documents=len({r['doc'] for r in scored}),
                directions=len({r['direction'] for r in scored}), observations=dict(counts), outcomes=dict(outcomes),
                mean_human_score={k: v / len(scored) for k, v in totals.items()},
                paired_interval_vs_route=paired_interval(scored, 'review', 'route'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('annotations', type=Path)
    parser.add_argument('builder', type=Path)
    parser.add_argument('judges', type=Path)
    parser.add_argument('--precheck-confirmation', action='store_true')
    parser.add_argument('--terra-first', action='store_true', help='swap the two reviewers')
    args = parser.parse_args()
    priors = json.loads(Path(__file__).with_name('prefix-priors.json').read_text())
    print(json.dumps(evaluate(project(args.annotations, args.builder), args.judges, priors,
                              precheck_confirmation=args.precheck_confirmation, terra_first=args.terra_first), indent=2))
