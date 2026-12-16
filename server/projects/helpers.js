import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getProjectRow } from './store.js';

/*
 * Helpers shared by the core pipeline steps and by modules (exposed as `studio.lib`).
 * Keep the signatures stable: modules depend on them.
 */

export const COMPOSER_ENV = { COMPOSER_NO_INTERACTION: '1', COMPOSER_PROCESS_TIMEOUT: '0', COMPOSER_MEMORY_LIMIT: '-1' };
export const COMPOSER_FLAGS = ['--no-interaction', '--no-progress', '--no-ansi'];

/** The project a job step works on. */
export function project(ctx) {
  const row = getProjectRow(ctx.params.projectId);
  if (!row) throw new Error(`Project ${ctx.params.projectId} no longer exists in Studio.`);
  return row;
}

export const inDir = (row, ...parts) => path.join(row.dir, ...parts);
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

/** `php webrium <args>` inside the project. */
export const artisan = (ctx, row, args, opts = {}) => ctx.exec(ctx.settings.php_bin, ['webrium', ...args], { cwd: row.dir, ...opts });

/** Refuses to wipe anything that does not look like a project folder of its own. */
function assertSafeToWipe(dir) {
  const home = os.homedir();
  if (!path.isAbsolute(dir) || dir === path.parse(dir).root || dir === home || path.dirname(dir) === path.parse(dir).root) {
    throw new Error(`Refusing to clear ${dir}`);
  }
}

/** Empties a folder this job created itself (leftovers of an interrupted attempt). */
export function emptyDir(dir) {
  assertSafeToWipe(dir);
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
}

/**
 * Runs PHP/PDO code against the local MySQL server. Credentials travel in the
 * environment, never in arguments, so they stay out of logs and `ps`.
 * The code sees a connected `$pdo`.
 */
export async function pdoRun(ctx, body, extraEnv = {}) {
  const s = ctx.settings;
  const code = `
    try {
      $pdo = new PDO('mysql:host=' . getenv('STUDIO_DB_HOST') . ';port=' . (int) getenv('STUDIO_DB_PORT'), getenv('STUDIO_DB_USER'), getenv('STUDIO_DB_PASS'), [PDO::ATTR_TIMEOUT => 10, PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
      ${body}
    } catch (Throwable $e) { fwrite(STDERR, $e->getMessage() . PHP_EOL); exit(1); }`;
  const res = await ctx.exec(s.php_bin, ['-r', code], {
    display: `${s.php_bin} -r <MySQL command>`,
    quiet: true,
    allowFail: true,
    timeout: 60_000,
    env: { STUDIO_DB_HOST: s.db_host, STUDIO_DB_PORT: String(s.db_port), STUDIO_DB_USER: s.db_username, STUDIO_DB_PASS: s.db_password, ...extraEnv },
  });
  if (res.code !== 0) throw new Error(`MySQL: ${res.stderr.trim() || `exit code ${res.code}`}`);
  return res.stdout.trim();
}

export async function httpStatus(url, follow = false) {
  const res = await fetch(url, { redirect: follow ? 'follow' : 'manual', signal: AbortSignal.timeout(30_000) });
  return res.status;
}
