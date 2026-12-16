import os from 'node:os';
import path from 'node:path';
import { getDb, now } from './db.js';

/**
 * Every setting Studio understands. Labels live in the web UI (web/src/i18n.js);
 * the server only knows keys, groups, types and defaults.
 *
 * types: string | number | path (absolute, ~ expanded) | list (array of strings) | secret
 */
export const SETTINGS_SCHEMA = [
  { key: 'projects_dir', group: 'general', type: 'path', default: path.join(os.homedir(), 'WebriumStudio', 'sites') },
  { key: 'dev_port_start', group: 'general', type: 'number', default: 8100 },
  { key: 'default_locale', group: 'general', type: 'string', default: 'fa' },

  { key: 'skeleton_package', group: 'repos', type: 'string', default: 'webrium/webrium' },
  { key: 'skeleton_repo', group: 'repos', type: 'string', default: '' },
  { key: 'org_plugins_repo', group: 'repos', type: 'string', default: 'git@github.com:webrium/org-plugins.git' },

  // Extra plugins installed on every project, whatever its type. Project types add their own.
  { key: 'default_plugins', group: 'plugins', type: 'list', default: [] },

  { key: 'php_bin', group: 'tools', type: 'string', default: 'php' },
  { key: 'composer_bin', group: 'tools', type: 'string', default: 'composer' },
  { key: 'node_bin', group: 'tools', type: 'string', default: 'node' },
  { key: 'npm_bin', group: 'tools', type: 'string', default: 'npm' },
  { key: 'git_bin', group: 'tools', type: 'string', default: 'git' },

  { key: 'db_host', group: 'database', type: 'string', default: '127.0.0.1' },
  { key: 'db_port', group: 'database', type: 'number', default: 3306 },
  { key: 'db_username', group: 'database', type: 'string', default: 'root' },
  { key: 'db_password', group: 'database', type: 'secret', default: '' },
];

const BY_KEY = new Map(SETTINGS_SCHEMA.map((s) => [s.key, s]));

export class SettingsError extends Error {}

/** Settings added by modules. Core keys are never replaced. */
export function registerSettings(defs, owner) {
  for (const def of defs) {
    if (!def?.key || !/^[a-z][a-z0-9_]*$/.test(def.key)) throw new SettingsError(`Invalid setting key: ${def?.key}`);
    if (BY_KEY.has(def.key)) throw new SettingsError(`Setting "${def.key}" already exists`);
    if (!['string', 'number', 'path', 'list', 'secret'].includes(def.type)) throw new SettingsError(`Setting "${def.key}" has an unknown type`);
    const entry = { group: 'modules', default: '', ...def, owner };
    SETTINGS_SCHEMA.push(entry);
    BY_KEY.set(entry.key, entry);
  }
}

/** Removes the settings a module registered (used when the module fails to load). */
export function unregisterSettings(owner) {
  for (let i = SETTINGS_SCHEMA.length - 1; i >= 0; i--) {
    if (SETTINGS_SCHEMA[i].owner === owner) BY_KEY.delete(SETTINGS_SCHEMA.splice(i, 1)[0].key);
  }
}

export function setSettingDefault(key, value) {
  const def = BY_KEY.get(key);
  if (!def) throw new SettingsError(`Unknown setting: ${key}`);
  def.default = value;
}

function normalize(def, value) {
  switch (def.type) {
    case 'number': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) throw new SettingsError(`${def.key}: expected a positive integer`);
      return n;
    }
    case 'list': {
      const items = Array.isArray(value) ? value : String(value ?? '').split(',');
      return items.map((v) => String(v).trim()).filter(Boolean);
    }
    case 'path': {
      let p = String(value ?? '').trim();
      if (p === '~' || p.startsWith('~/')) p = path.join(os.homedir(), p.slice(1));
      if (!path.isAbsolute(p)) throw new SettingsError(`${def.key}: expected an absolute path`);
      return path.normalize(p);
    }
    default:
      return String(value ?? '').trim();
  }
}

/** All values (defaults merged in). Secrets are included: never send this to a client. */
export function getSettings() {
  const rows = getDb().prepare('SELECT key, value FROM settings').all();
  const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  const out = {};
  for (const def of SETTINGS_SCHEMA) out[def.key] = def.key in stored ? stored[def.key] : def.default;
  return out;
}

export function getSetting(key) {
  if (!BY_KEY.has(key)) throw new SettingsError(`Unknown setting: ${key}`);
  return getSettings()[key];
}

/** Values safe to show: a secret becomes { set: boolean }. */
export function getPublicSettings() {
  const values = getSettings();
  for (const def of SETTINGS_SCHEMA) {
    if (def.type === 'secret') values[def.key] = { set: values[def.key] !== '' };
  }
  return values;
}

/**
 * Applies a partial update. A secret sent as undefined is left unchanged;
 * send '' or null to clear it.
 */
export function updateSettings(patch) {
  const db = getDb();
  const stmt = db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  );
  const normalized = [];
  for (const [key, raw] of Object.entries(patch ?? {})) {
    const def = BY_KEY.get(key);
    if (!def) throw new SettingsError(`Unknown setting: ${key}`);
    if (raw === undefined) continue;
    normalized.push([key, normalize(def, raw ?? '')]);
  }
  for (const [key, value] of normalized) stmt.run(key, JSON.stringify(value), now());
  return getPublicSettings();
}
