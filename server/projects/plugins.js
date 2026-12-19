import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db.js';
import { getProjectType } from '../modules/registry.js';
import { PLUGIN_SOURCE, cacheDir, latestZip, readDefinition } from './sources.js';
import { compareVersions, requiredByMap } from './plugin-plan.js';

/*
 * Reads what a project has installed and what org-plugins offers, and keeps the setup
 * notes (docs/plugins.md). Never writes into a project: only the plugin CLI does that.
 */

const REGISTRY = path.join('storage', 'app', 'plugins', 'plugins.json');

/** Installed plugins from the project's own registry. Map name -> info. */
export function readInstalled(row) {
  const file = path.join(row.dir, REGISTRY);
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${REGISTRY}: ${err.message}`);
  }
  for (const p of data.installed ?? []) {
    map.set(p.name, {
      name: p.name,
      version: p.version,
      status: p.status ?? 'active',
      description: p.description ?? '',
      installed_at: p.installed_at ?? null,
      setup_guide: p.meta?.installation?.setup_guide ?? null,
    });
  }
  return map;
}

export const orgPluginsDir = () => cacheDir(PLUGIN_SOURCE.name);

/** Newest package of every plugin in the cached org-plugins. Map name -> { name, version, zip, requires, description }. */
export function readAvailable() {
  const dir = orgPluginsDir();
  const map = new Map();
  const defs = path.join(dir, 'definitions');
  if (!fs.existsSync(defs) || !fs.existsSync(path.join(dir, 'dist'))) return map;
  for (const file of fs.readdirSync(defs)) {
    if (!file.endsWith('.json')) continue;
    const name = file.slice(0, -5);
    try {
      const def = readDefinition(dir, name);
      const { zip, version } = latestZip(dir, name);
      map.set(name, { name, version, zip, requires: def.require ?? {}, npm: def.npm && typeof def.npm === 'object' ? def.npm : {}, description: def.description ?? '' });
    } catch {
      // A definition without a package is not installable; leave it out of the list.
    }
  }
  return map;
}

/** Names the project type forbids removing. */
export function protectedNames(row, settings) {
  const type = getProjectType(row.kind);
  return new Set(type.protect.flatMap((p) => (typeof p === 'function' ? p(settings) : [p])));
}

export function pluginOverview(row, settings) {
  const installed = readInstalled(row);
  const available = readAvailable();
  const requiredBy = requiredByMap([...installed.keys()], available);
  const locked = protectedNames(row, settings);
  const notes = listSetupNotes(row.id);
  const noteOf = new Map(notes.map((n) => [n.plugin, n]));
  return {
    source_ready: available.size > 0,
    installed: [...installed.values()].map((p) => {
      const latest = available.get(p.name)?.version ?? null;
      return {
        ...p,
        latest,
        update_available: !!latest && compareVersions(latest, p.version) > 0,
        required_by: requiredBy.get(p.name) ?? [],
        protected: locked.has(p.name),
        setup: noteOf.get(p.name) ?? null,
      };
    }),
    available: [...available.values()]
      .filter((p) => !installed.has(p.name))
      .map((p) => ({ name: p.name, version: p.version, description: p.description, client: /^client/.test(p.name), requires: Object.keys(p.requires).filter((k) => !k.includes('/') && k !== 'webrium') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    setup: notes,
  };
}

// ---------------------------------------------------------------- setup notes

/** Where a plugin's setup guide ended up in the project (relative path), or null. */
export function findSetupGuide(row, plugin, registryGuide) {
  const candidates = [
    registryGuide,
    `${plugin.toUpperCase()}_SETUP.md`,
    ...(() => {
      const dir = path.join(row.dir, 'system-docs', 'other-plugins-docs', plugin);
      return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('_SETUP.md')).map((f) => path.join('system-docs', 'other-plugins-docs', plugin, f)) : [];
    })(),
  ].filter(Boolean);
  return candidates.find((rel) => fs.existsSync(path.join(row.dir, rel))) ?? null;
}

export function listSetupNotes(projectId) {
  return getDb().prepare('SELECT plugin, version, guide, status, created_at, done_at FROM plugin_setup WHERE project_id = ? ORDER BY id').all(projectId);
}

export function addSetupNote(projectId, { plugin, version, guide }) {
  getDb()
    .prepare(
      `INSERT INTO plugin_setup (project_id, plugin, version, guide, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)
       ON CONFLICT(project_id, plugin) DO UPDATE SET version = excluded.version, guide = excluded.guide, status = 'pending', created_at = excluded.created_at, done_at = NULL`,
    )
    .run(projectId, plugin, version, guide, new Date().toISOString());
}

export function removeSetupNote(projectId, plugin) {
  getDb().prepare('DELETE FROM plugin_setup WHERE project_id = ? AND plugin = ?').run(projectId, plugin);
}

export function markSetupDone(projectId, plugin) {
  const res = getDb()
    .prepare("UPDATE plugin_setup SET status = 'done', done_at = ? WHERE project_id = ? AND plugin = ?")
    .run(new Date().toISOString(), projectId, plugin);
  return res.changes > 0;
}
