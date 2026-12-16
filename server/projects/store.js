import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { getDb, now, transaction } from '../db.js';
import { getSettings } from '../settings.js';
import { createJob, getJob } from '../jobs/runner.js';
import { isPortFree } from '../lib/net.js';
import { ProjectError, deriveNames, validateBrand } from './names.js';
import { defaultProjectType, getProjectType } from '../modules/registry.js';
import { decodeIcon } from './png.js';
import { devStatus } from './devserver.js';

export const iconPath = (id) => path.join(DATA_DIR, 'projects', String(id), 'icon.png');

const withMeta = (row) => (row ? { ...row, meta: JSON.parse(row.meta || '{}') } : null);

export function getProjectRow(id) {
  return withMeta(getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id));
}

export function listProjectRows() {
  return getDb().prepare('SELECT * FROM projects ORDER BY id DESC').all().map(withMeta);
}

/** Project status shown to users: creating | ready | failed (derived from the create job). */
export function effectiveStatus(row) {
  if (row.status === 'ready') return 'ready';
  const job = row.create_job_id ? getJob(row.create_job_id) : null;
  return job && (job.status === 'queued' || job.status === 'running') ? 'creating' : 'failed';
}

export function presentProject(row) {
  const dev = devStatus(row);
  const base = `http://127.0.0.1:${row.port}`;
  return {
    id: row.id,
    slug: row.slug,
    short_name: row.short_name,
    full_name: row.full_name,
    dir: row.dir,
    db_name: row.db_name,
    port: row.port,
    kind: row.kind,
    meta: row.meta,
    has_icon: !!row.has_icon,
    status: effectiveStatus(row),
    create_job_id: row.create_job_id,
    created_at: row.created_at,
    ready_at: row.ready_at,
    dev: { running: dev.running, pid: dev.pid },
    urls: { site: base, admin: `${base}/admin-auth/login` },
  };
}

async function pickPort(start) {
  const used = new Set(listProjectRows().map((p) => p.port));
  for (let port = start; port < start + 500; port++) {
    if (!used.has(port) && (await isPortFree(port))) return port;
  }
  throw new ProjectError(`No free port found from ${start} (Settings > General).`);
}

/**
 * Registers a project and queues its creation job. Nothing is written to the
 * projects folder here; the job does it step by step.
 */
export async function createProject({ short_name, full_name, icon, type: typeId } = {}) {
  const brand = validateBrand({ short_name, full_name });
  const type = getProjectType(typeId || defaultProjectType());
  const names = deriveNames(brand.short_name);
  const meta = type.meta ? type.meta(brand, names) : {};
  const settings = getSettings();
  const dir = path.join(settings.projects_dir, names.slug);
  const png = icon ? decodeIcon(icon) : null;

  const db = getDb();
  if (db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(names.slug)) {
    throw new ProjectError(`A project named "${names.slug}" already exists.`);
  }
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    throw new ProjectError(`The folder ${dir} already exists and is not empty.`);
  }
  const port = await pickPort(settings.dev_port_start);

  const id = transaction(db, () => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO projects (slug, short_name, full_name, dir, db_name, port, kind, meta, has_icon, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'creating', ?, ?)`,
      )
      .run(names.slug, brand.short_name, brand.full_name, dir, names.db_name, port, type.id, JSON.stringify(meta), png ? 1 : 0, now(), now());
    return Number(lastInsertRowid);
  });

  if (png) {
    fs.mkdirSync(path.dirname(iconPath(id)), { recursive: true });
    fs.writeFileSync(iconPath(id), png);
  }
  const job = createJob('create-project', { projectId: id, kind: type.id }, { projectId: id });
  db.prepare('UPDATE projects SET create_job_id = ?, updated_at = ? WHERE id = ?').run(job.id, now(), id);
  return { project: presentProject(getProjectRow(id)), job };
}

/** Merges `patch` into the project's JSON `meta` (data owned by the project type's module). */
export function updateProjectMeta(id, patch) {
  const row = getProjectRow(id);
  if (!row) throw new ProjectError(`Project ${id} not found`);
  const meta = { ...row.meta, ...patch };
  getDb().prepare('UPDATE projects SET meta = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(meta), now(), id);
  return meta;
}

export function markReady(id) {
  getDb().prepare("UPDATE projects SET status = 'ready', ready_at = ?, updated_at = ? WHERE id = ?").run(now(), now(), id);
}

export function setDevPid(id, pid) {
  getDb().prepare('UPDATE projects SET dev_pid = ?, updated_at = ? WHERE id = ?').run(pid, now(), id);
}

/** Removes the project from Studio only. Its folder and database stay untouched. */
export function removeProjectRecord(id) {
  const row = getProjectRow(id);
  if (!row) throw new ProjectError(`Project ${id} not found`);
  if (effectiveStatus(row) === 'creating') throw new ProjectError('The project is being created; cancel its job first.');
  getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
  fs.rmSync(path.dirname(iconPath(id)), { recursive: true, force: true });
  return row;
}

/** Per-project secrets (modules/nitrocode/docs/nitro-design.md). Values are never returned by any HTTP route. */
export function getProjectSecret(projectId, name) {
  return getDb().prepare('SELECT value FROM project_secrets WHERE project_id = ? AND name = ?').get(projectId, name)?.value ?? null;
}

export function setProjectSecret(projectId, name, value) {
  getDb()
    .prepare('INSERT INTO project_secrets (project_id, name, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (project_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(projectId, name, String(value), now());
}
