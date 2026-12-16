import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR } from '../config.js';
import { getDb } from '../db.js';
import { getSettings } from '../settings.js';
import { isPortFree } from '../lib/net.js';
import { ProjectError } from './names.js';

/*
 * Development server: PHP's built-in server serving the project's public/ folder
 * with the already-built assets. It is started detached, so it keeps running when
 * Studio restarts; its pid is stored in the projects table. Studio only manages
 * the processes it started.
 */

export const logPath = (id) => path.join(DATA_DIR, 'logs', `project-${id}.log`);

/** True only if the pid is alive and is the php server we started (guards against pid reuse). */
function isOurServer(pid, port) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (err.code !== 'EPERM') return false;
  }
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
    return cmdline.includes('-S') && cmdline.includes(`127.0.0.1:${port}`);
  } catch {
    return true; // no /proc (not Linux): trust the pid
  }
}

export function devStatus(row) {
  const running = isOurServer(row.dev_pid, row.port);
  return { running, pid: running ? row.dev_pid : null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForPort(port, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000), redirect: 'manual' });
      return true;
    } catch {
      await sleep(300);
    }
  }
  return false;
}

export async function startDevServer(row) {
  if (devStatus(row).running) return devStatus(row);
  if (!fs.existsSync(path.join(row.dir, 'public', 'index.php'))) throw new ProjectError('The project has not been created yet.');
  if (!(await isPortFree(row.port))) throw new ProjectError(`Port ${row.port} is already in use by another program.`);

  fs.mkdirSync(path.dirname(logPath(row.id)), { recursive: true });
  const out = fs.openSync(logPath(row.id), 'a');
  const child = spawn(getSettings().php_bin, ['-S', `127.0.0.1:${row.port}`, '-t', 'public'], {
    cwd: row.dir,
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4' },
  });
  child.on('error', () => {});
  child.unref();
  fs.closeSync(out);

  getDb().prepare('UPDATE projects SET dev_pid = ? WHERE id = ?').run(child.pid, row.id);
  if (!(await waitForPort(row.port, 15_000))) {
    stopByPid(child.pid);
    getDb().prepare('UPDATE projects SET dev_pid = NULL WHERE id = ?').run(row.id);
    throw new ProjectError(`The server did not start. See ${logPath(row.id)}`);
  }
  return { running: true, pid: child.pid };
}

function stopByPid(pid) {
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

export async function stopDevServer(row) {
  const { running, pid } = devStatus(row);
  if (running) {
    stopByPid(pid);
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && isOurServer(pid, row.port)) await sleep(100);
    if (isOurServer(pid, row.port)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
  }
  getDb().prepare('UPDATE projects SET dev_pid = NULL WHERE id = ?').run(row.id);
}
