#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
/*
 * WebriumStudio CLI. Works directly on the Studio database, so it runs with or
 * without the web server. Jobs started here show up in the web UI, and jobs
 * started in the web UI can be followed, resumed or cancelled here.
 *
 *   studio check                          run the system check
 *   studio settings                       list settings (secrets masked)
 *   studio settings get <key>
 *   studio settings set <key> <value>     lists: comma separated; secrets: use --stdin
 *   studio project list
 *   studio project types
 *   studio project create --short <name> --full <name> [--type <id>] [--icon <512.png>]
 *   studio modules
 *   studio plugin list|available|setup <project>   (setup <project> done <name> marks a note done)
 *   studio plugin plan <project> add|update|remove <names...>
 *   studio plugin install|update|remove <project> <names...>   (update with no names = all)
 *   studio repos [update [names...]]
 *   studio export create|list <project>
 *   studio project show|start|stop|remove <id>
 *   studio job types
 *   studio job run <type> [--param k=v]...
 *   studio job list [--status s] [--limit n]
 *   studio job show <id>
 *   studio job logs <id> [--follow]
 *   studio job resume <id>
 *   studio job cancel <id>
 *
 * Add --json for machine-readable output. Exit code is 1 when a job fails.
 */
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import { getDb } from '../server/db.js';
import { createProject, getProjectRow, listProjectRows, presentProject, removeProjectRecord } from '../server/projects/store.js';
import { startDevServer, stopDevServer } from '../server/projects/devserver.js';
import { loadModules, listModules } from '../server/modules/loader.js';
import { defaultProjectType, listProjectTypes } from '../server/modules/registry.js';
import { SETTINGS_SCHEMA, getPublicSettings, getSettings, updateSettings } from '../server/settings.js';
import { markSetupDone, pluginOverview } from '../server/projects/plugins.js';
import { exportPath, listExports } from '../server/projects/exports.js';
import { listRepos } from '../server/projects/repos.js';
import { planForProject } from '../server/jobs/types/plugins-change.js';
import {
  createJob, claimJob, executeJob, getJob, getSteps, getLogs, listJobs, listJobTypes, resumeJob, cancelJob, TERMINAL,
} from '../server/jobs/runner.js';

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: 'boolean', default: false },
    param: { type: 'string', multiple: true, default: [] },
    type: { type: 'string' },
    short: { type: 'string' },
    full: { type: 'string' },
    icon: { type: 'string' },
    status: { type: 'string' },
    limit: { type: 'string' },
    follow: { type: 'boolean', short: 'f', default: false },
    stdin: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const color = process.stdout.isTTY && !opts.json;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const STREAM_STYLE = { cmd: '36', stderr: '33', warn: '33', error: '31' };
const STATUS_STYLE = { succeeded: '32', failed: '31', cancelled: '90', running: '36', queued: '90', skipped: '90', pending: '90' };

const out = (data, text) => console.log(opts.json ? JSON.stringify(data, null, 2) : text);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function printLog(row) {
  if (opts.json) return console.log(JSON.stringify(row));
  const style = STREAM_STYLE[row.stream];
  console.log(style ? paint(style, row.line) : row.line);
}

function jobLine(j) {
  return `#${j.id}  ${paint(STATUS_STYLE[j.status] ?? '0', j.status.padEnd(9))}  ${j.type.padEnd(16)}  ${j.title}  ${paint('90', j.created_at)}`;
}

function showJob(id) {
  const job = getJob(id);
  if (!job) throw new Error(`Job ${id} not found`);
  const steps = getSteps(id);
  const lines = [jobLine(job)];
  if (job.error) lines.push(paint('31', `  error: ${job.error}`));
  for (const s of steps) lines.push(`  ${paint(STATUS_STYLE[s.status] ?? '0', s.status.padEnd(9))}  ${s.title}${s.error ? paint('31', `  (${s.error})`) : ''}`);
  out({ ...job, steps }, lines.join('\n'));
  return job;
}

/** Prints logs until the job ends (another process may be running it). */
async function follow(id, after = 0) {
  for (;;) {
    const logs = getLogs(id, { after, limit: 2000 });
    logs.forEach(printLog);
    if (logs.length) after = logs.at(-1).id;
    const job = getJob(id);
    if (TERMINAL.has(job.status) && logs.length < 2000) return job;
    if (logs.length < 2000) await sleep(400);
  }
}

/** Claims and runs a queued job here; if a server took it, follows it instead. */
async function runHere(id) {
  let cancelling = false;
  process.on('SIGINT', () => {
    if (cancelling) process.exit(130);
    cancelling = true;
    console.error(paint('33', '\nCancelling... (press Ctrl+C again to quit at once)'));
    try {
      cancelJob(id);
    } catch {
      /* already finished */
    }
  });

  let waitingNoted = false;
  for (;;) {
    if (claimJob(id)) {
      const job = await executeJob(id, { onLog: printLog });
      return job;
    }
    const job = getJob(id);
    if (job.status !== 'queued') return follow(id);
    if (!waitingNoted) {
      console.error(paint('90', `Job #${id} is waiting: another job with the same lock is running.`));
      waitingNoted = true;
    }
    await sleep(1000);
  }
}

function parseParams(list) {
  const params = {};
  for (const item of list) {
    const i = item.indexOf('=');
    if (i < 1) throw new Error(`--param expects key=value, got "${item}"`);
    params[item.slice(0, i)] = item.slice(i + 1);
  }
  return params;
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.replace(/\r?\n$/, '');
}

function usage() {
  console.log(`Usage:
  studio check
  studio settings | settings get <key> | settings set <key> <value> [--stdin]
  studio project list | show <id> | start <id> | stop <id> | remove <id>
  studio project types | create --short <name> --full <name> [--type <id>] [--icon <file.png>]
  studio modules
  studio repos [update [names...]]   (shared clones of org-plugins and docs; update = fetch + reset)
  studio export create|list <project>
  studio plugin list|available|setup <project>   (setup <project> done <name> marks a note done)
  studio plugin plan <project> add|update|remove <names...>
  studio plugin install|update|remove <project> <names...>   (update with no names = all)
  studio job types | list [--status s] [--limit n] | show <id> | logs <id> [-f]
  studio job run <type> [--param k=v]... | resume <id> | cancel <id>
  Options: --json`);
}

async function main() {
  getDb();
  await loadModules();
  const [cmd, sub, ...rest] = positionals;
  if (opts.help || !cmd) return usage();

  if (cmd === 'check') return finish(await runHere(createJob('system-check').id));

  if (cmd === 'settings') {
    if (!sub) {
      const values = getPublicSettings();
      return out(values, SETTINGS_SCHEMA.map((d) => `${paint('90', d.group.padEnd(9))} ${d.key.padEnd(18)} ${JSON.stringify(values[d.key])}`).join('\n'));
    }
    if (sub === 'get') {
      const def = SETTINGS_SCHEMA.find((d) => d.key === rest[0]);
      if (!def) throw new Error(`Unknown setting: ${rest[0]}`);
      const value = getPublicSettings()[def.key];
      return out(value, typeof value === 'string' ? value : JSON.stringify(value));
    }
    if (sub === 'set') {
      const [key, ...value] = rest;
      const raw = opts.stdin ? await readStdin() : value.join(' ');
      const def = SETTINGS_SCHEMA.find((d) => d.key === key);
      if (def?.type === 'secret' && !opts.stdin && raw) throw new Error('Pass secrets with --stdin so they stay out of shell history');
      updateSettings({ [key]: raw });
      return out({ ok: true }, `${key} updated`);
    }
  }

  if (cmd === 'modules') {
    const mods = listModules();
    return out(mods, mods.map((m) => `${m.name.padEnd(14)} ${m.version.padEnd(8)} ${paint(m.status === 'loaded' ? '32' : '31', m.status.padEnd(7))} ${m.status === 'loaded' ? m.title : m.error}`).join('\n') || 'No modules');
  }

  if (cmd === 'project') {
    const id = Number(rest[0]);
    const need = () => {
      const row = getProjectRow(id);
      if (!row) throw new Error(`Project ${rest[0]} not found`);
      return row;
    };
    const line = (p) => `#${p.id}  ${paint(STATUS_STYLE[p.status === 'ready' ? 'succeeded' : p.status] ?? '0', p.status.padEnd(8))}  ${p.short_name.padEnd(14)} ${p.full_name}  ${paint('90', `${p.dev.running ? 'running' : 'stopped'} ${p.urls.site}`)}`;
    switch (sub) {
      case 'list': {
        const all = listProjectRows().map(presentProject);
        return out(all, all.map(line).join('\n') || 'No projects');
      }
      case 'show': {
        const p = presentProject(need());
        return out(p, Object.entries(p).map(([k, v]) => `${k.padEnd(14)} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n'));
      }
      case 'types': {
        const types = listProjectTypes();
        return out({ default: defaultProjectType(), types }, types.map((t) => `${t.id.padEnd(12)} ${t.id === defaultProjectType() ? '(default) ' : ''}${t.title}  ${paint('90', t.module ? `module: ${t.module}` : 'core')}`).join('\n'));
      }
      case 'create': {
        if (!opts.short || !opts.full) throw new Error('--short and --full are required');
        const icon = opts.icon ? fs.readFileSync(opts.icon).toString('base64') : undefined;
        const { project, job } = await createProject({ short_name: opts.short, full_name: opts.full, icon, type: opts.type });
        console.error(paint('90', `Project #${project.id} registered, job #${job.id} created`));
        return finish(await runHere(job.id));
      }
      case 'start':
        await startDevServer(need());
        return out({ ok: true }, `Started: ${presentProject(need()).urls.site}`);
      case 'stop':
        await stopDevServer(need());
        return out({ ok: true }, 'Stopped');
      case 'remove': {
        const row = need();
        await stopDevServer(row);
        removeProjectRecord(row.id);
        return out({ ok: true }, `Removed from Studio. Files stay in ${row.dir}; database "${row.db_name}" is untouched.`);
      }
    }
  }

  if (cmd === 'plugin') {
    const row = getProjectRow(Number(rest[0]));
    if (!row) throw new Error(`Project ${rest[0]} not found. Usage: studio plugin <list|available|plan|install|update|remove|setup> <project> ...`);
    const names = rest.slice(1);
    const params = (() => {
      if (sub === 'install') return { add: names };
      if (sub === 'update') return { update: names[0] === 'all' || !names.length ? 'all' : names };
      if (sub === 'remove') return { remove: names };
      return null;
    })();
    if (sub === 'list' || sub === 'available' || sub === 'setup' && names[0] !== 'done') {
      const ov = pluginOverview(row, getSettings());
      if (sub === 'list') {
        return out(ov.installed, ov.installed.map((p) => `${p.name.padEnd(16)} ${p.version.padEnd(9)} ${p.update_available ? paint('33', `-> ${p.latest}`) : paint('90', 'current')}${p.required_by.length ? paint('90', `  required by ${p.required_by.join(', ')}`) : ''}${p.protected ? paint('90', '  (protected)') : ''}`).join('\n') || 'No plugins installed');
      }
      if (sub === 'available') {
        if (!ov.source_ready) throw new Error('org-plugins is not cached yet. Run: studio job run refresh-sources');
        return out(ov.available, ov.available.map((p) => `${p.name.padEnd(18)} ${p.version.padEnd(9)} ${paint('90', p.requires.length ? `requires ${p.requires.join(', ')}` : '')}`).join('\n'));
      }
      return out(ov.setup, ov.setup.map((n) => `${n.plugin.padEnd(16)} ${n.status.padEnd(8)} ${row.dir}/${n.guide}`).join('\n') || 'No setup notes');
    }
    if (sub === 'setup' && names[0] === 'done') {
      if (!markSetupDone(row.id, names[1])) throw new Error(`No setup note for "${names[1]}"`);
      return out({ ok: true }, 'Marked done');
    }
    if (sub === 'plan') {
      const [what, ...list] = names;
      if (!['add', 'update', 'remove'].includes(what)) throw new Error('Usage: studio plugin plan <project> add|update|remove <names...>');
      const plan = planForProject(row, getSettings(), { [what]: what === 'update' && (!list.length || list[0] === 'all') ? 'all' : list });
      return out(plan, plan.errors.length ? plan.errors.map((e) => paint('31', e)).join('\n') : plan.actions.map((a) => `${a.op.padEnd(7)} ${a.name} ${a.version ?? ''}`).join('\n'));
    }
    if (params) {
      const plan = planForProject(row, getSettings(), params);
      if (plan.errors.length) throw new Error(plan.errors.join('\n'));
      const job = createJob('plugins-change', { projectId: row.id, ...params }, { projectId: row.id });
      console.error(paint('90', `Job #${job.id} created`));
      return finish(await runHere(job.id));
    }
    throw new Error('Usage: studio plugin <list|available|plan|install|update|remove|setup> <project> [names...]');
  }

  if (cmd === 'repos') {
    if (!sub) {
      const all = listRepos(getSettings()).map(({ name, owner, url, info }) => ({ name, owner, url, info }));
      return out(all, all.map((r) => `${r.name.padEnd(14)} ${r.info ? `${r.info.commit.slice(0, 8)}  ${r.info.date.slice(0, 10)}  ${r.info.subject.slice(0, 50)}` : paint('33', 'not cached')}  ${paint('90', `(${r.owner})`)}`).join('\n'));
    }
    if (sub === 'update') {
      const job = createJob('refresh-sources', { repos: rest });
      console.error(paint('90', `Job #${job.id} created`));
      return finish(await runHere(job.id));
    }
    throw new Error('Usage: studio repos [update [names...]]');
  }

  if (cmd === 'export') {
    const row = getProjectRow(Number(rest[0]));
    if (!row) throw new Error(`Project ${rest[0]} not found. Usage: studio export create|list <project>`);
    if (sub === 'list') {
      const all = listExports(row.id).map((e) => ({ ...e, path: exportPath(row.slug, e.file) }));
      return out(all, all.map((e) => `#${e.id}  ${(e.size / 1024 / 1024).toFixed(1).padStart(7)} MB  ${String(e.files).padStart(6)} files  ${e.path}`).join('\n') || 'No exports');
    }
    if (sub === 'create') {
      const job = createJob('export-project', { projectId: row.id }, { projectId: row.id });
      console.error(paint('90', `Job #${job.id} created`));
      return finish(await runHere(job.id));
    }
    throw new Error('Usage: studio export create|list <project>');
  }

  if (cmd === 'job') {
    const id = Number(rest[0]);
    switch (sub) {
      case 'types':
        return out(listJobTypes(), listJobTypes().map((t) => `${t.type.padEnd(18)} ${t.description}`).join('\n'));
      case 'list': {
        const jobs = listJobs({ status: opts.status, limit: Number(opts.limit) || 20 });
        return out(jobs, jobs.map(jobLine).join('\n') || 'No jobs');
      }
      case 'show':
        return showJob(id);
      case 'logs': {
        if (!getJob(id)) throw new Error(`Job ${id} not found`);
        if (opts.follow) return finish(await follow(id));
        return getLogs(id, { limit: 100000 }).forEach(printLog);
      }
      case 'run': {
        if (!rest[0]) throw new Error('Job type required (see: studio job types)');
        const job = createJob(rest[0], parseParams(opts.param));
        console.error(paint('90', `Job #${job.id} created`));
        return finish(await runHere(job.id));
      }
      case 'resume':
        resumeJob(id);
        return finish(await runHere(id));
      case 'cancel':
        cancelJob(id);
        return out({ ok: true }, `Cancel requested for job #${id}`);
    }
  }

  usage();
  process.exitCode = 2;
}

function finish(job) {
  if (!opts.json) console.log(`\n${jobLine(job)}`);
  else console.log(JSON.stringify({ job: { ...job, steps: getSteps(job.id) } }));
  process.exitCode = job.status === 'succeeded' ? 0 : 1;
}

main().catch((err) => {
  console.error(paint('31', `Error: ${err.message}`));
  process.exitCode = 1;
});
