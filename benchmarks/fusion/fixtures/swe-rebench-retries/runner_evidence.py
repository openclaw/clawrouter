"""Recognize a limited set of test commands and their observed runner summaries."""
import re
import shlex

ANSI = re.compile(r'\x1b\[[0-?]*[ -/]*[@-~]')
FAILURES = re.compile(r'\b[1-9]\d* (?:failed|errors?|failures?)\b', re.I)
PYTEST_SUMMARY = re.compile(
    r'(?m)^\s*=*\s*(?:\d+ [\w-]+,\s*)*\d+ [\w-]+ in [\d.]+s(?: \([\d:]+\))?\s*=*\s*$'
)
GO_OK = re.compile(r'(?m)^ok\s+\S+\s+(?:[\d.]+s|\(cached\))\s*$')
RUST_OK = re.compile(r'(?m)^test result: ok\.\s+[1-9]\d* passed;\s+0 failed;')
JS_OK = re.compile(r'(?im)^\s*Tests\s*:?\s+([^\n]+)$')


def family(words):
    """Read a command's executable and supported subcommand, ignoring common launchers."""
    words = list(words)
    if words[:1] == ['env']:
        words.pop(0)
    while words and re.fullmatch(r'[A-Za-z_]\w*=.*', words[0]):
        words.pop(0)
    if len(words) >= 2 and words[0] == 'timeout' and re.fullmatch(r'[\d.]+[smh]?', words[1]):
        words = words[2:]
    if words[:2] == ['uv', 'run']:
        words = words[2:]
    if not words:
        return None
    exe = words[0].rsplit('/', 1)[-1]
    args = words[1:]
    if exe in ('pytest', 'py.test'):
        return 'python'
    if re.fullmatch(r'python(?:\d+(?:\.\d+)*)?', exe) and args[:1] == ['-m'] and args[1:2] in (['pytest'], ['unittest']):
        return 'python'
    if exe in ('cargo', 'go') and args[:1] == ['test']:
        return exe
    if exe in ('jest', 'vitest') or (exe in ('npm', 'pnpm', 'yarn', 'bun', 'npx')
                                    and args[:1] in (['test'], ['jest'], ['vitest'])):
        return 'js'
    if exe in ('npm', 'pnpm', 'yarn', 'bun') and args[:2] == ['run', 'test']:
        return 'js'
    return None


def invocation(command):
    """Identify simple foreground invocations. Only allow a directory setup and a line-count filter."""
    if not isinstance(command, str) or not command.strip() or any(s in command for s in ('\n', '<<', '$(', '\x60')):
        return None
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=';&|()<>')
        lexer.whitespace_split = True
        words = list(lexer)
    except ValueError:
        return None
    segments = [[]]
    operators = []
    i = 0
    while i < len(words):
        if words[i:i + 3] == ['2', '>&', '1']:
            i += 3
            continue
        word = words[i]
        if word in ('&&', ';', '||', '|', '&'):
            operators.append(word)
            segments.append([])
        else:
            segments[-1].append(word)
        i += 1
    for i, segment in enumerate(segments):
        runner = family(segment)
        if not runner:
            continue
        cd_only = all(len(s) == 2 and s[0] == 'cd' for s in segments[:i]) and all(op == '&&' for op in operators[:i])
        filters_only = all(re.fullmatch(r'(?:head|tail)(?: -n \d+| -\d+)?', ' '.join(s))
                           for s in segments[i + 1:]) and all(op == '|' for op in operators[i:])
        direct = cd_only and filters_only and not any(w in ('>', '<', '>>', '(', ')') for w in segment)
        return runner, direct
    return None


def passed(runner, content):
    if not isinstance(content, str):
        return False
    content = ANSI.sub('', content).replace('\r', '\n')
    if FAILURES.search(content):
        return False
    if runner == 'python':
        if any(re.search(r'\b[1-9]\d* passed\b', m[0]) for m in PYTEST_SUMMARY.finditer(content)):
            return True
        suite = re.search(r'(?m)^Ran ([1-9]\d*) tests? in [\d.]+s\s*\n\s*OK(?: \(skipped=(\d+)\))?\s*$', content)
        return bool(suite and int(suite[1]) > int(suite[2] or 0))
    if runner == 'cargo':
        return bool(RUST_OK.search(content)) and 'test result: FAILED' not in content
    if runner == 'go':
        return bool(GO_OK.search(content) and re.search(r'(?m)^\s*--- PASS: \S+', content)) and not re.search(r'(?m)^FAIL(?:\s|$)', content)
    if runner == 'js':
        return any(re.search(r'\b[1-9]\d* passed\b', m[1]) for m in JS_OK.finditer(content))
    return False


def last_test(events):
    """Return evidence for the last recognizable call in dispatch order, even when results are missing."""
    state = 'no_run'
    latest = None
    for event in events:
        if event['type'] == 'tool_call' and event.get('tool') in ('bash_terminal', 'bash'):
            data = event.get('input')
            call = invocation(data.get('command')) if isinstance(data, dict) else None
            if call is not None:
                latest = event['tool_call_id'], *call
                state = 'unconfirmed'
        elif event['type'] == 'tool_result' and latest and latest[0] == event.get('tool_call_id'):
            _, runner, direct = latest
            if direct and event.get('status') == 'success' and passed(runner, event.get('content')):
                state = 'pass'
            else:
                state = 'unconfirmed'
    return state
