export class GoSourceSyntaxError extends Error {
  constructor(path, line, column, description) {
    super('invalid_go_source');
    this.name = 'GoSourceSyntaxError';
    this.path = path;
    this.line = line;
    this.column = column;
    this.diagnostics = `${path}:${line}:${column}: ${description}`;
  }
}

export function identifyGoSourceSyntaxError(error, path) {
  if (!(error instanceof Error) || error.message !== 'command_failed'
    || typeof error.stderr !== 'string' || typeof path !== 'string'
    || !/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
    || path.split('/').some(part => part === '.' || part === '..')) return null;
  const first = error.stderr.split(/\r?\n/, 1)[0];
  const prefix = `panic: ${path}:`;
  if (!first.startsWith(prefix)) return null;
  const match = /^([1-9]\d*):([1-9]\d*): (.+)$/.exec(first.slice(prefix.length));
  if (!match || !Number.isSafeInteger(Number(match[1])) || !Number.isSafeInteger(Number(match[2]))) return null;
  return new GoSourceSyntaxError(path, Number(match[1]), Number(match[2]), match[3]);
}
