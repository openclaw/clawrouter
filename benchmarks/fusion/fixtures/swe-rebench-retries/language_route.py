"""Fit or query a single-attempt programming-language router."""

import argparse
import csv
import json
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

DIRECTORY = Path(__file__).parent


@dataclass(frozen=True)
class Example:
    issue: str
    repo: str
    language: str
    advantage: Fraction


def read_examples(issues_path, attempts_path, primary, challenger):
    if not primary.strip() or not challenger.strip() or primary == challenger:
        raise ValueError('choose two distinct model IDs')
    meta = {}
    with issues_path.open(newline='') as source:
        for row in csv.DictReader(source):
            issue = row['issue']
            repo, language = row['repo'].strip(), row['language'].strip().casefold()
            if not issue.strip() or issue in meta or not repo or not language:
                raise ValueError('invalid or duplicate issue metadata')
            meta[issue] = (repo, language)
    scores = defaultdict(lambda: {primary: {}, challenger: {}})
    with attempts_path.open(newline='') as source:
        for row in csv.DictReader(source):
            model, issue = row['config'], row['issue']
            if model not in (primary, challenger):
                continue
            index = int(row['index'])
            if (issue not in meta or index < 0 or index in scores[issue][model]
                    or row['resolved'] not in ('0', '1') or row.get('matched', '1') != '1'):
                raise ValueError('invalid, duplicate or unmatched calibration attempt')
            scores[issue][model][index] = int(row['resolved'])
    examples = []
    for issue, arms in scores.items():
        first, second = arms[primary], arms[challenger]
        if first.keys() != second.keys():
            raise ValueError('both models must have the same draw indices for each calibration issue')
        advantage = Fraction(sum(second.values()) - sum(first.values()), len(first))
        examples.append(Example(issue, *meta[issue], advantage))
    if not examples:
        raise ValueError('no paired calibration issues')
    return examples


def fit(examples, primary, challenger, *, pool_languages=False):
    groups = defaultdict(list)
    for example in examples:
        groups['*' if pool_languages else example.language].append(example)
    routes = {}
    for language, group in sorted(groups.items()):
        repositories = {x.repo.casefold() for x in group}
        if len(group) >= 5 and len(repositories) >= 3 and sum(x.advantage for x in group) > 0:
            routes[language] = challenger
    return {'default': primary, 'routes': routes}


def choose(table, language):
    return table['routes'].get(language.strip().casefold(), table['default'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    command = parser.add_subparsers(dest='command', required=True)
    fit_args = command.add_parser('fit', help='write a routing table to stdout')
    fit_args.add_argument('--issues', type=Path, default=DIRECTORY / 'issues.csv')
    fit_args.add_argument('--attempts', type=Path, default=DIRECTORY / 'runs.csv')
    fit_args.add_argument('--primary', default='opus-5')
    fit_args.add_argument('--challenger', default='gpt-5.6-sol')
    select_args = command.add_parser('choose', help='print one model ID from a saved table')
    select_args.add_argument('table', type=Path)
    select_args.add_argument('language')
    args = parser.parse_args()
    if args.command == 'fit':
        data = read_examples(args.issues, args.attempts, args.primary, args.challenger)
        print(json.dumps(fit(data, args.primary, args.challenger), indent=2))
    else:
        print(choose(json.loads(args.table.read_text()), args.language))
