import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { getDb } from '../db.js';

/** Exports live under Studio's data folder: data/exports/<slug>/<file>.zip; the stage is data/exports/.stage/<job>. */
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const exportDir = (slug) => path.join(EXPORTS_DIR, slug);
export const stageDir = (jobId) => path.join(EXPORTS_DIR, '.stage', String(jobId));

export function addExport(projectId, { file, size, files, jobId }) {
  const res = getDb()
    .prepare('INSERT INTO exports (project_id, file, size, files, job_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(projectId, file, size, files, jobId ?? null, new Date().toISOString());
  return Number(res.lastInsertRowid);
}

export function listExports(projectId) {
  return getDb().prepare('SELECT id, file, size, files, created_at FROM exports WHERE project_id = ? ORDER BY id DESC').all(projectId);
}

export function getExport(projectId, id) {
  return getDb().prepare('SELECT id, file, size, files, created_at FROM exports WHERE project_id = ? AND id = ?').get(projectId, id);
}

/** Path of an export's zip, refusing anything outside the project's export folder. */
export function exportPath(slug, file) {
  const dir = exportDir(slug);
  const full = path.join(dir, path.basename(file));
  if (path.dirname(full) !== dir) throw new Error('Invalid export file name');
  return full;
}

/** Removes the file and its record. Only called when the user asks. */
export function deleteExport(slug, row) {
  fs.rmSync(exportPath(slug, row.file), { force: true });
  getDb().prepare('DELETE FROM exports WHERE id = ?').run(row.id);
}
