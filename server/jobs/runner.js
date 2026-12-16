import { getDb, now, transaction } from '../db.js';
import { getSettings } from '../settings.js';
import { run, formatCommand, ExecError } from '../lib/exec.js';
import { JOB_TYPES } from './types/index.js';

/*
 * Job model
 * ---------
 * A job is an ordered list of steps defined by a job type (server/jobs/types/*).
 * Jobs, steps and every log line are stored in SQLite, so the web UI, the CLI and
 * Claude Code all see the same history, and any process can follow a job's logs.
 *
 * - Job status:  queued -> running -> succeeded | failed | cancelled
 * - Step status: pending -> running -> succeeded | failed | skipped | cancelled
 * - Resume: a failed or cancelled job goes back to queued; steps that already
 *   succeeded (or were skipped) are not run again.
 * - Lock key: jobs with the same lock key (by default one per project) never run
 *   at the same time, even across processes.
 * - A running job records its process id. If that process dies, the job is
 *   marked failed ("interrupted") and can be resumed.
 */

export const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const DONE_STEPS = new Set(['succeeded', 'skipped']);

export class SkipStep extends Error {}

export class JobError extends Error {}

function getType(type) {
  const def = JOB_TYPES[type];
  if (!def) throw new JobError(`Unknown job type: ${type}`);
  return def;
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function parseJob(row) {
  if (!row) return null;
  return { ...row, params: JSON.parse(row.params), state: JSON.parse(row.state), cancel_requested: !!row.cancel_requested };
}

export function getJob(id) {
  return parseJob(getDb().prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

export function getSteps(jobId) {
  return getDb().prepare('SELECT * FROM job_steps WHERE job_id = ? ORDER BY idx').all(jobId);
}

export function listJobs({ limit = 50, status, projectId, type } = {}) {
  const where = [];
  const args = [];
  if (status) where.push('status = ?') && args.push(status);
  if (type) where.push('type = ?') && args.push(type);
  if (projectId !== undefined) where.push('project_id IS ?') && args.push(projectId);
  const sql = `SELECT * FROM jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return getDb().prepare(sql).all(...args, limit).map(parseJob);
}

export function getLogs(jobId, { after = 0, limit = 1000 } = {}) {
  return getDb()
    .prepare('SELECT id, step_key, stream, line, ts FROM job_logs WHERE job_id = ? AND id > ? ORDER BY id LIMIT ?')
    .all(jobId, after, limit);
}

export function listJobTypes() {
  return Object.values(JOB_TYPES).map((t) => ({ type: t.type, description: t.description ?? '', params: t.params ?? [] }));
}

/** Creates a queued job and its pending steps. Returns the job. */
export function createJob(type, params = {}, { projectId = null } = {}) {
  const def = getType(type);
  def.validate?.(params);
  const steps = def.steps(params);
  const lockKey = def.lockKey?.(params, projectId) ?? (projectId ? `project:${projectId}` : `type:${type}`);
  const title = typeof def.title === 'function' ? def.title(params) : def.title;
  const db = getDb();

  const id = transaction(db, () => {
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO jobs (type, title, project_id, lock_key, params, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(type, title, projectId, lockKey, JSON.stringify(params), 'queued', now());
    const insertStep = db.prepare(
      'INSERT INTO job_steps (job_id, idx, key, title, status) VALUES (?, ?, ?, ?, ?)',
    );
    steps.forEach((s, i) => insertStep.run(lastInsertRowid, i, s.key, s.title, 'pending'));
    return Number(lastInsertRowid);
  });
  return getJob(id);
}

/** Marks running jobs whose process is gone as failed, so they can be resumed. */
export function recoverStaleJobs() {
  const db = getDb();
  const running = db.prepare("SELECT id, pid FROM jobs WHERE status = 'running'").all();
  for (const job of running) {
    if (pidAlive(job.pid) && job.pid !== process.pid) continue;
    if (job.pid === process.pid && activeJobs.has(job.id)) continue;
    transaction(db, () => {
      db.prepare(
        "UPDATE jobs SET status = 'failed', error = 'Interrupted: the process running it stopped', finished_at = ? WHERE id = ?",
      ).run(now(), job.id);
      db.prepare(
        "UPDATE job_steps SET status = 'failed', error = 'Interrupted', finished_at = ? WHERE job_id = ? AND status = 'running'",
      ).run(now(), job.id);
    });
  }
}

/**
 * Atomically moves a queued job to running for this process, unless another job
 * with the same lock key is running. Returns true when claimed.
 */
export function claimJob(id) {
  recoverStaleJobs();
  const res = getDb()
    .prepare(
      `UPDATE jobs SET status = 'running', pid = ?, started_at = ?, finished_at = NULL, error = NULL,
         attempts = attempts + 1
       WHERE id = ? AND status = 'queued'
         AND NOT EXISTS (SELECT 1 FROM jobs o WHERE o.lock_key = jobs.lock_key AND o.status = 'running')`,
    )
    .run(process.pid, now(), id);
  return res.changes === 1;
}

/** Puts a failed or cancelled job back in the queue; finished steps are kept. */
export function resumeJob(id) {
  const db = getDb();
  const job = getJob(id);
  if (!job) throw new JobError(`Job ${id} not found`);
  if (!['failed', 'cancelled'].includes(job.status)) throw new JobError(`Job ${id} is ${job.status}; only failed or cancelled jobs can be resumed`);
  transaction(db, () => {
    db.prepare(
      "UPDATE job_steps SET status = 'pending', error = NULL, started_at = NULL, finished_at = NULL WHERE job_id = ? AND status NOT IN ('succeeded', 'skipped')",
    ).run(id);
    db.prepare("UPDATE jobs SET status = 'queued', error = NULL, cancel_requested = 0, finished_at = NULL WHERE id = ?").run(id);
  });
  return getJob(id);
}

/** Cancels a queued job at once; asks a running job (in any process) to stop. */
export function cancelJob(id) {
  const db = getDb();
  const job = getJob(id);
  if (!job) throw new JobError(`Job ${id} not found`);
  if (job.status === 'queued') {
    transaction(db, () => {
      db.prepare("UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ?").run(now(), id);
      db.prepare("UPDATE job_steps SET status = 'cancelled' WHERE job_id = ? AND status = 'pending'").run(id);
    });
  } else if (job.status === 'running') {
    db.prepare('UPDATE jobs SET cancel_requested = 1 WHERE id = ?').run(id);
  } else {
    throw new JobError(`Job ${id} is already ${job.status}`);
  }
  return getJob(id);
}

const activeJobs = new Map();

/**
 * Runs a job this process has claimed. Never throws for step failures; the
 * outcome is stored on the job. `onLog` receives each stored log row (CLI echo).
 */
export async function executeJob(id, { onLog } = {}) {
  const db = getDb();
  const job = getJob(id);
  if (!job || job.status !== 'running' || job.pid !== process.pid) throw new JobError(`Job ${id} is not claimed by this process`);

  const def = getType(job.type);
  const controller = new AbortController();
  activeJobs.set(id, controller);

  const insertLog = db.prepare('INSERT INTO job_logs (job_id, step_key, stream, line, ts) VALUES (?, ?, ?, ?, ?)');
  const setStep = db.prepare('UPDATE job_steps SET status = ?, error = ?, started_at = COALESCE(?, started_at), finished_at = ? WHERE job_id = ? AND key = ?');
  let currentStep = null;

  const log = (line, stream = 'info') => {
    const row = { step_key: currentStep, stream, line: String(line), ts: now() };
    const { lastInsertRowid } = insertLog.run(id, row.step_key, row.stream, row.line, row.ts);
    onLog?.({ id: Number(lastInsertRowid), ...row });
  };

  const state = { ...job.state };
  const ctx = {
    job,
    params: job.params,
    settings: getSettings(),
    signal: controller.signal,
    state,
    log: (line) => log(line, 'info'),
    warn: (line) => log(line, 'warn'),
    setState(key, value) {
      state[key] = value;
      db.prepare('UPDATE jobs SET state = ? WHERE id = ?').run(JSON.stringify(state), id);
    },
    skip(reason) {
      throw new SkipStep(reason);
    },
    /**
     * Runs a command, streaming its output into the job log. Throws on a non-zero
     * exit unless allowFail is set. Pass secrets through `env`, never `args`.
     * `display` replaces the logged command line (for long inline scripts).
     * `quiet` keeps output out of the log (it is still returned).
     */
    async exec(command, args = [], opts = {}) {
      const { allowFail = false, quiet = false, display, ...rest } = opts;
      log(`$ ${display ?? formatCommand(command, args)}`, 'cmd');
      const result = await run(command, args, {
        ...rest,
        signal: controller.signal,
        onLine: quiet ? undefined : (line, stream) => log(line, stream),
      });
      if (result.code !== 0 && !allowFail) {
        throw new ExecError(`Command failed with exit code ${result.code}: ${formatCommand(command, args)}`, result);
      }
      return result;
    },
  };

  const cancelWatch = setInterval(() => {
    const row = db.prepare('SELECT cancel_requested FROM jobs WHERE id = ?').get(id);
    if (row?.cancel_requested) controller.abort();
  }, 500);

  let failed = 0;
  let fatal = null;
  try {
    const stored = new Map(getSteps(id).map((s) => [s.key, s]));
    const steps = def.steps(job.params);
    for (const step of steps) {
      const prev = stored.get(step.key);
      if (prev && DONE_STEPS.has(prev.status)) continue;
      if (controller.signal.aborted) break;

      currentStep = step.key;
      if (!prev) {
        db.prepare('INSERT INTO job_steps (job_id, idx, key, title, status) VALUES (?, ?, ?, ?, ?)').run(id, steps.indexOf(step), step.key, step.title, 'pending');
      }
      setStep.run('running', null, now(), null, id, step.key);
      try {
        await step.run(ctx);
        setStep.run('succeeded', null, null, now(), id, step.key);
      } catch (err) {
        if (err instanceof SkipStep) {
          log(`Skipped: ${err.message}`);
          setStep.run('skipped', null, null, now(), id, step.key);
        } else if (controller.signal.aborted) {
          setStep.run('cancelled', 'Cancelled', null, now(), id, step.key);
          break;
        } else {
          log(err.message, 'error');
          setStep.run('failed', err.message, null, now(), id, step.key);
          failed++;
          if (!step.continueOnError) {
            fatal = err.message;
            break;
          }
        }
      }
      currentStep = null;
    }
  } catch (err) {
    fatal = err.message;
    log(err.stack || err.message, 'error');
  } finally {
    clearInterval(cancelWatch);
    activeJobs.delete(id);
  }

  currentStep = null;
  let status = 'succeeded';
  let error = null;
  if (controller.signal.aborted) {
    status = 'cancelled';
    db.prepare("UPDATE job_steps SET status = 'cancelled' WHERE job_id = ? AND status = 'pending'").run(id);
  } else if (fatal || failed) {
    status = 'failed';
    error = fatal ?? `${failed} step(s) failed`;
  }
  db.prepare('UPDATE jobs SET status = ?, error = ?, finished_at = ?, pid = NULL WHERE id = ?').run(status, error, now(), id);
  log(`Job ${status}${error ? `: ${error}` : ''}`, status === 'succeeded' ? 'info' : 'error');
  return getJob(id);
}

/** Stops every job this process runs (their child processes too); they end as cancelled. */
export async function stopActiveJobs(waitMs = 6000) {
  for (const controller of activeJobs.values()) controller.abort();
  const deadline = Date.now() + waitMs;
  while (activeJobs.size && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
}

/** Server-side queue: runs queued jobs up to `max` at once, respecting lock keys. */
export function startQueue({ max = 2, intervalMs = 2000 } = {}) {
  let draining = false;
  const drain = () => {
    if (draining) return;
    draining = true;
    try {
      const queued = getDb().prepare("SELECT id FROM jobs WHERE status = 'queued' ORDER BY id").all();
      for (const { id } of queued) {
        if (activeJobs.size >= max) break;
        if (claimJob(id)) {
          executeJob(id)
            .catch((err) => console.error(`Job ${id} crashed:`, err))
            .finally(() => setImmediate(drain));
        }
      }
    } finally {
      draining = false;
    }
  };
  recoverStaleJobs();
  const timer = setInterval(drain, intervalMs);
  drain();
  return { drain, stop: () => clearInterval(timer) };
}
