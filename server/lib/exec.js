import { spawn } from 'node:child_process';

export class ExecError extends Error {
  constructor(message, result) {
    super(message);
    this.result = result;
  }
}

/**
 * Runs a command without a shell. Output is split into lines and passed to onLine
 * as it arrives; up to `captureLimit` characters of each stream are also returned.
 * The child gets its own process group so an abort or timeout kills its children
 * too (composer, npm and git spawn helpers).
 *
 * Resolves with { code, signal, stdout, stderr } whatever the exit code.
 * Rejects only when the command cannot start, is aborted, or times out.
 */
export function run(command, args = [], options = {}) {
  const { cwd, env, signal, timeout = 0, onLine, input, captureLimit = 1_000_000 } = options;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ExecError('Cancelled'));

    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const captured = { stdout: '', stderr: '' };
    let finished = false;
    let stopReason = null;

    const killGroup = () => {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
      setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* already gone */
        }
      }, 3000).unref();
    };

    const stop = (reason) => {
      if (finished || stopReason) return;
      stopReason = reason;
      killGroup();
    };

    const onAbort = () => stop('Cancelled');
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = timeout > 0 ? setTimeout(() => stop(`Timed out after ${timeout} ms`), timeout) : null;

    for (const stream of ['stdout', 'stderr']) {
      let pending = '';
      child[stream].setEncoding('utf8');
      child[stream].on('data', (chunk) => {
        if (captured[stream].length < captureLimit) captured[stream] += chunk;
        pending += chunk;
        const lines = pending.split(/\r?\n|\r/);
        pending = lines.pop();
        for (const line of lines) onLine?.(line, stream);
      });
      child[stream].on('end', () => {
        if (pending) onLine?.(pending, stream);
        pending = '';
      });
    }

    child.on('error', (err) => {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new ExecError(err.code === 'ENOENT' ? `Command not found: ${command}` : err.message));
    });

    child.on('close', (code, sig) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const result = { code, signal: sig, ...captured };
      if (stopReason) reject(new ExecError(stopReason, result));
      else resolve(result);
    });

    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** For logs: quotes arguments that contain spaces. Never pass secrets as arguments. */
export function formatCommand(command, args = []) {
  return [command, ...args].map((a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a)).join(' ');
}
