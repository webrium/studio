import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_FILE } from './config.js';

/**
 * Ordered schema migrations. Never edit an applied entry; append a new one.
 * The applied count is stored in PRAGMA user_version.
 */
const MIGRATIONS = [
  `
  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE jobs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    type             TEXT NOT NULL,
    title            TEXT NOT NULL,
    project_id       INTEGER,
    lock_key         TEXT NOT NULL,
    params           TEXT NOT NULL DEFAULT '{}',
    state            TEXT NOT NULL DEFAULT '{}',
    status           TEXT NOT NULL,
    error            TEXT,
    pid              INTEGER,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    attempts         INTEGER NOT NULL DEFAULT 0,
    created_at       TEXT NOT NULL,
    started_at       TEXT,
    finished_at      TEXT
  );
  CREATE INDEX jobs_status ON jobs (status);
  CREATE INDEX jobs_lock ON jobs (lock_key, status);

  CREATE TABLE job_steps (
    job_id      INTEGER NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    idx         INTEGER NOT NULL,
    key         TEXT NOT NULL,
    title       TEXT NOT NULL,
    status      TEXT NOT NULL,
    error       TEXT,
    started_at  TEXT,
    finished_at TEXT,
    PRIMARY KEY (job_id, key)
  );

  CREATE TABLE job_logs (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id   INTEGER NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    step_key TEXT,
    stream   TEXT NOT NULL,
    line     TEXT NOT NULL,
    ts       TEXT NOT NULL
  );
  CREATE INDEX job_logs_job ON job_logs (job_id, id);
  `,
  `
  CREATE TABLE projects (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    slug          TEXT NOT NULL UNIQUE,
    short_name    TEXT NOT NULL,
    full_name     TEXT NOT NULL,
    dir           TEXT NOT NULL,
    db_name       TEXT NOT NULL,
    port          INTEGER NOT NULL,
    plugin_name   TEXT NOT NULL,
    theme_name    TEXT NOT NULL,
    has_icon      INTEGER NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'creating',
    create_job_id INTEGER,
    dev_pid       INTEGER,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    ready_at      TEXT
  );
  `,
  // Modules phase: a project has a type (kind) and a JSON blob of module data (meta).
  // The client plugin and theme names moved into meta (they belong to the nitrocode module).
  `
  ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'webrium';
  ALTER TABLE projects ADD COLUMN meta TEXT NOT NULL DEFAULT '{}';
  UPDATE projects SET kind = 'nitrocode', meta = json_object('plugin_name', plugin_name, 'theme_name', theme_name);
  ALTER TABLE projects DROP COLUMN plugin_name;
  ALTER TABLE projects DROP COLUMN theme_name;
  `,
  // Phase 2: setup guides of newly installed plugins that still need a human or Claude Code.
  `
  CREATE TABLE plugin_setup (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    plugin      TEXT NOT NULL,
    version     TEXT NOT NULL,
    guide       TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL,
    done_at     TEXT,
    UNIQUE (project_id, plugin)
  );
  `,
  // Phase 3: zip exports Studio made (the files live in data/exports/<slug>/).
  `
  CREATE TABLE exports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    files       INTEGER NOT NULL,
    job_id      INTEGER,
    created_at  TEXT NOT NULL
  );
  `,
  // Phase 5: per-project secrets (for example the NitroApi key). Never returned by any API.
  `
  CREATE TABLE project_secrets (
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (project_id, name)
  );
  `,
];

let db;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(conn) {
  const current = conn.prepare('PRAGMA user_version').get().user_version;
  for (let i = current; i < MIGRATIONS.length; i++) {
    transaction(conn, () => {
      conn.exec(MIGRATIONS[i]);
      conn.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

/** Runs fn inside BEGIN IMMEDIATE (takes the write lock up front, safe across processes). */
export function transaction(conn, fn) {
  conn.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    conn.exec('COMMIT');
    return result;
  } catch (err) {
    conn.exec('ROLLBACK');
    throw err;
  }
}

export const now = () => new Date().toISOString();
