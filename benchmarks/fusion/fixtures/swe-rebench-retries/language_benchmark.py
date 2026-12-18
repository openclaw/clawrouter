"""Replay the single-call routing rule with held-out repositories, owners or an external pair."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

from language_route import DIRECTORY, choose, fit, read_examples
from replay import GPT, OPUS, Score, load_snapshot

EXTERNAL = {OPUS: 'd9d2704f964df64f1eeec13d8eb949fd6581a057802a905beeb937e6498be76a',
            GPT: '0b7d2328b7792900d96a3113782d8bc124a85459ee89376bb09da1c8ef570d43'}
LANGUAGES = {
    'java': {'apache/druid', 'apache/lucene', 'google/gson', 'javaparser/javaparser', 'projectlombok/lombok', 'reactivex/rxjava'},
    'rust': {'astral-sh/ruff', 'burntsushi/ripgrep', 'nushell/nushell', 'sharkdp/bat', 'tokio-rs/axum', 'tokio-rs/tokio', 'uutils/coreutils'},
}


def assign(training, targets, pooled):
    table = fit(training, OPUS, GPT, pool_languages=pooled)
    return {x.issue: choose(table, '*' if pooled else x.language) for x in targets}


def predictions(examples, *, by_owner, fixed, pooled):
    groups = defaultdict(list)
    for x in examples:
        group = x.repo.split('/', 1)[0].casefold() if by_owner else x.repo
        groups[group].append(x)
    if fixed:
        training, targets = [], []
        for group, members in groups.items():
            (targets if hashlib.sha256(group.encode()).digest()[0] % 2 else training).extend(members)
        return assign(training, targets, pooled)
    selected = {}
    for group, targets in groups.items():
        training = [x for other, members in groups.items() if other != group for x in members]
        selected.update(assign(training, targets, pooled))
    return selected


def score(runs, choices):
    per_draw = []
    for k in range(5):
        scores = {m: Score() for m in (OPUS, GPT, 'routed')}
        for issue, choice in choices.items():
            primary = runs[issue][OPUS, k]
            for key, model in ((OPUS, OPUS), (GPT, GPT), ('routed', choice)):
                selected = runs[issue][model, k]
                scores[key].add(selected, primary, [selected])
        per_draw.append({m: vars(s) for m, s in scores.items()})
    return {'issues': len(choices), 'assignedGPT': sum(m == GPT for m in choices.values()), 'draws': per_draw}


def transfer(examples, filenames):
    data = {}
    for model, filename in zip((OPUS, GPT), filenames, strict=True):
        raw = filename.read_bytes()
        if hashlib.sha256(raw).hexdigest() != EXTERNAL[model]:
            raise ValueError('unexpected external submission')
        data[model] = json.loads(raw, parse_float=Decimal)
    if len(data[OPUS]) != 300 or data[OPUS].keys() != data[GPT].keys():
        raise ValueError('expected identical external issue sets')
    table = fit(examples, OPUS, GPT)
    if set(table['routes']) - LANGUAGES.keys():
        raise ValueError('external language map only covers Java and Rust overrides')
    training_repos = {x.repo.casefold() for x in examples}
    report = {}
    for scope in ('all', 'newRepositories'):
        totals = Counter()
        for issue, primary in data[OPUS].items():
            repo = issue.rsplit('-', 1)[0].replace('__', '/').casefold()
            if scope == 'newRepositories' and repo in training_repos:
                continue
            language = next((k for k, repos in LANGUAGES.items() if repo in repos), 'other')
            chosen = choose(table, language)
            challenger, result = data[GPT][issue], data[chosen][issue]
            totals.update(issues=1, gptChoices=int(chosen == GPT), resolved=int(result['resolved']),
                          rescued=int(result['resolved'] and not primary['resolved']),
                          regressed=int(primary['resolved'] and not result['resolved']), cost=result['cost'],
                          opus=int(primary['resolved']), gpt=int(challenger['resolved']),
                          opusCost=primary['cost'], gptCost=challenger['cost'])
        report[scope] = dict(totals)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--transfer', nargs=2, type=Path, metavar=('OPUS_JSON', 'GPT_JSON'))
    args = parser.parse_args()
    issues_path = DIRECTORY / 'issues.csv'
    if hashlib.sha256(issues_path.read_bytes()).hexdigest() != '64bdede5e389efcd6c5f96ca2b4f51a4fe835ee447a4e4f818d0ffad02a3b8f8':
        raise ValueError('unexpected July issue metadata')
    examples = read_examples(issues_path, DIRECTORY / 'runs.csv', OPUS, GPT)
    runs, excluded = load_snapshot()
    if excluded or len(examples) != 111 or set(runs) != {x.issue for x in examples}:
        raise ValueError('incomplete July evaluation')
    report = {}
    for by_owner in (False, True):
        for fixed in (False, True):
            name = ('owner' if by_owner else 'repository') + ('Hash' if fixed else 'LeaveOut')
            report[name] = {policy: score(runs, predictions(examples, by_owner=by_owner, fixed=fixed, pooled=pooled))
                            for policy, pooled in [('language', False), ('global', True)]}
    if args.transfer:
        report['external'] = transfer(examples, args.transfer)
    print(json.dumps(report, default=str, indent=2))
