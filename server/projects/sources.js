import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { GIT_ENV } from '../lib/git.js';
import { ProjectError } from './names.js';
import { compareVersions } from './plugin-plan.js';

/*
 * Repository cache (docs/repositories.md)
 * ---------------------------------------
 * org-plugins (plugin zips and definitions) and any repository a project type asks for are cloned
 * once into Studio's data folder. Projects never clone: plugins are installed from the cache and
 * documentation is copied out of it (without .git). Updating is an explicit action (syncRepo).
 */
/** The repository plugin zips and definitions come from (org-plugins layout: definitions/, dist/). */
export const PLUGIN_SOURCE = { name: 'org-plugins', setting: 'org_plugins_repo' };

export const cacheDir = (name) => path.join(DATA_DIR, 'cache', 'repos', name);

/** Clones the repository into the cache, or brings an existing clone up to date. */
export async function syncRepo(ctx, name, url) {
  if (!url) throw new ProjectError(`No URL is configured for ${name} (Settings > Repositories).`);
  const git = ctx.settings.git_bin;
  const dir = cacheDir(name);
  const opts = { env: GIT_ENV };

  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true }); // leftovers of an interrupted clone
    await ctx.exec(git, ['clone', '--quiet', url, dir], opts);
    return;
  }
  await ctx.exec(git, ['-C', dir, 'remote', 'set-url', 'origin', url], opts);
  await ctx.exec(git, ['-C', dir, 'fetch', '--quiet', '--prune', 'origin'], opts);
  await ctx.exec(git, ['-C', dir, 'remote', 'set-head', 'origin', '--auto'], { ...opts, allowFail: true, quiet: true });
  await ctx.exec(git, ['-C', dir, 'reset', '--quiet', '--hard', 'origin/HEAD'], opts);
}

/** Makes sure the repository is cloned. Never fetches: updating is the user's call (Settings > Repositories). */
export async function ensureRepo(ctx, name, url) {
  if (fs.existsSync(path.join(cacheDir(name), '.git'))) {
    const info = repoInfo(name, ctx.settings.git_bin);
    ctx.log(`${name}: using the cached copy${info ? ` (${info.commit.slice(0, 8)}, ${info.date.slice(0, 10)}, "${info.subject}")` : ''}`);
    return;
  }
  ctx.log(`${name}: not cached yet, cloning...`);
  await syncRepo(ctx, name, url);
}

/** Last commit of a cached repository, or null when it is not cached. */
export function repoInfo(name, gitBin = 'git') {
  const dir = cacheDir(name);
  if (!fs.existsSync(path.join(dir, '.git'))) return null;
  try {
    const out = execFileSync(gitBin, ['-C', dir, 'log', '-1', '--format=%H%x09%cI%x09%s'], { encoding: 'utf8', env: GIT_ENV, timeout: 10_000 }).trim();
    const [commit, date, ...subject] = out.split('\t');
    return { commit, date, subject: subject.join('\t') };
  } catch {
    return null;
  }
}

/** Copies a cached repository's files (not its .git folder) to `dest`. Returns the number of files. */
export function copyFromCache(name, dest) {
  const src = cacheDir(name);
  if (!fs.existsSync(src)) throw new ProjectError(`${name} is not cached yet. Update the repositories in Settings first.`);
  const tmp = `${dest}.studio-tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  let files = 0;
  fs.cpSync(src, tmp, {
    recursive: true,
    filter: (from) => {
      if (path.basename(from) === '.git') return false;
      if (fs.statSync(from).isFile()) files++;
      return true;
    },
  });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(tmp, dest);
  return files;
}

export function readDefinition(orgPluginsDir, name) {
  const file = path.join(orgPluginsDir, 'definitions', `${name}.json`);
  if (!fs.existsSync(file)) throw new ProjectError(`Plugin "${name}" has no definition in org-plugins.`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function latestZip(orgPluginsDir, name) {
  const distDir = path.join(orgPluginsDir, 'dist');
  const pattern = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-v(\\d+(?:\\.\\d+)*(?:-[\\w.]+)?)\\.zip$`);
  const found = fs
    .readdirSync(distDir)
    .map((f) => ({ f, m: pattern.exec(f) }))
    .filter((x) => x.m)
    .map((x) => ({ file: x.f, version: x.m[1] }))
    .sort((a, b) => compareVersions(b.version, a.version));
  if (!found.length) throw new ProjectError(`Plugin "${name}" has no exported package in org-plugins/dist.`);
  return { zip: path.join(distDir, found[0].file), version: found[0].version };
}

/**
 * Works out what to install: the requested plugins plus everything they require,
 * in dependency order, with their latest packages and the
 * Composer packages they declare.
 *
 * Plugin dependencies are the `require` keys without a "/" (other than the
 * framework itself, "webrium"); keys with a "/" are Composer packages.
 */
export function resolvePlugins(orgPluginsDir, requested) {
  const wanted = [...requested];
  const plan = [];
  const done = new Set();
  const visiting = new Set();

  const visit = (name, from) => {
    if (done.has(name)) return;
    if (visiting.has(name)) throw new ProjectError(`Circular plugin dependency at "${name}".`);
    visiting.add(name);
    let def;
    try {
      def = readDefinition(orgPluginsDir, name);
    } catch (err) {
      throw from ? new ProjectError(`${err.message} (required by ${from})`) : err;
    }
    for (const key of Object.keys(def.require ?? {})) {
      if (!key.includes('/') && key !== 'webrium') visit(key, name);
    }
    const { zip, version } = latestZip(orgPluginsDir, name);
    plan.push({ name, version, zip, requires: def.require ?? {} });
    visiting.delete(name);
    done.add(name);
  };
  wanted.forEach((n) => visit(n));

  const composer = {};
  for (const p of plan) {
    for (const [pkg, constraint] of Object.entries(p.requires)) {
      if (pkg.includes('/') && !(pkg in composer)) composer[pkg] = constraint;
    }
  }
  return { plugins: plan.map(({ name, version, zip }) => ({ name, version, zip })), composer };
}
