"""Compare the worker-visible issue to the published task before scoring candidate repairs."""
import argparse
import hashlib
import json
import re
from pathlib import Path


def fingerprint(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def worker_issue(trace):
    messages = [m['content'] for m in trace['prompts'] if m['role'] == 'user']
    if len(messages) != 1 or not isinstance(messages[0], str):
        raise ValueError('expected one public issue prompt')
    parts = re.split(r'(?m)^# (ISSUE DESCRIPTION|ADDITIONAL ADVICE)[ \t]*\r?$', messages[0])
    if len(parts) != 5 or parts[1::2] != ['ISSUE DESCRIPTION', 'ADDITIONAL ADVICE'] or not parts[2].strip():
        raise ValueError('ambiguous issue boundaries')
    return parts[2].strip()


def compare(trace, task):
    issue = trace.get('instance_id')
    if not isinstance(issue, str) or not issue or task['instance_id'] != issue:
        raise ValueError('trajectory and task must refer to the same issue')
    worker = worker_issue(trace)
    published = task['problem_statement']
    interface = task.get('interface')
    if not isinstance(published, str) or not published.strip() or (interface is not None and not isinstance(interface, str)):
        raise ValueError('invalid published issue or interface')
    published, interface = published.strip(), (interface or '').strip()
    base = None
    if interface and published.endswith(interface):
        base = published[:-len(interface)].rstrip()
    if worker == published:
        status = 'same'
    elif base == worker:
        status = 'criteria_missing_from_worker'
    else:
        status = 'different'
    return dict(issue=issue, status=status, worker_sha256=fingerprint(worker), published_sha256=fingerprint(published),
                published_without_interface_sha256=fingerprint(base) if base is not None else None)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('trajectory', type=Path)
    parser.add_argument('task', type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(json.loads(args.trajectory.read_text()), json.loads(args.task.read_text())), indent=2))
