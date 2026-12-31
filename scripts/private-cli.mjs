export function privateCliFailure(result, operation) {
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  let category = 'command-failed', remedy = 'Check the CLI version and operation prerequisites.';
  if (result.error && result.error.code !== 'ETIMEDOUT') {
    category = 'start-failed'; remedy = 'Check that the configured CLI is installed and executable.';
  } else if (result.reason === 'cancelled') {
    category = 'cancelled'; remedy = 'Confirm the operation outcome before retrying.';
  } else if (result.reason === 'timeout' || result.error?.code === 'ETIMEDOUT') {
    category = 'timeout'; remedy = 'Command timed out; check connectivity and confirm the operation outcome before retrying.';
  } else if (result.reason === 'output-limit') {
    category = 'output-limit'; remedy = 'Check CLI compatibility; output exceeded the capture limit.';
  } else if (/\b(?:401|403|10000)\b|authentication error|unauthorized|permission denied|resource not accessible|forbidden/i.test(output)) {
    category = 'authentication-or-permission'; remedy = 'Check the configured credential and its permissions for this operation.';
  } else if (/\b429\b|rate limit/i.test(output)) {
    category = 'rate-limit'; remedy = 'Wait for the provider limit to reset before retrying.';
  } else if (/\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT)\b|fetch failed|connection refused/i.test(output)) {
    category = 'network'; remedy = 'Check connectivity and confirm the operation outcome before retrying.';
  }
  return new Error(`${operation}: ${category}. ${remedy}`);
}

export function githubSecretInput(name, value) {
  const escaped = value.replace(/[\\\r\n"$]/g, character => ({ '\r': '\\r', '\n': '\\n' }[character] ?? `\\${character}`));
  return `${name}="${escaped}"\n`;
}
