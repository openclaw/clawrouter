import { spawn } from 'node:child_process';
import { privateCliFailure } from './private-cli.mjs';
export function command(args, { env = process.env, timeout = 10 * 60_000, signal, quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Deployment command cancelled')); return; }
    const child = spawn('pnpm', args, { env: { ...env, CI: 'true', WRANGLER_SEND_METRICS: 'false' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', bytes = 0, stopped = false, reason, force;
    const killGroup = (signal) => { try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
    const stop = (cause = 'timeout') => {
      if (stopped) return;
      stopped = true;
      reason = cause;
      killGroup('SIGTERM');
      force = setTimeout(() => killGroup('SIGKILL'), 5_000);
    };
    const timer = setTimeout(stop, timeout);
    const abort = () => stop('cancelled');
    signal?.addEventListener('abort',abort,{once:true});
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) return stop('output-limit');
      stdout += chunk.toString(); if (!quiet) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => { bytes += chunk.length; if (bytes > 8 * 1024 * 1024) return stop('output-limit'); stderr += chunk.toString(); if (!quiet) process.stderr.write(chunk); });
    child.on('error', (error) => { clearTimeout(timer); clearTimeout(force); signal?.removeEventListener('abort',abort); reject(privateCliFailure({ error }, 'Deployment command')); });
    child.on('close', (code) => {
      clearTimeout(timer); clearTimeout(force);
      signal?.removeEventListener('abort',abort);
      // Ensure a timed-out pnpm cannot leave Wrangler running after rollback.
      if (stopped) killGroup('SIGKILL');
      if (stopped || code !== 0) reject(privateCliFailure({ reason, stdout, stderr }, 'Deployment command'));
      else resolve(stdout);
    });
  });
}
