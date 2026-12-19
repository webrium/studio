import fs from 'node:fs';
import { COMPOSER_ENV, COMPOSER_FLAGS, artisan, httpStatus, inDir, project, readJson } from '../../projects/helpers.js';
import { PLUGIN_SOURCE, ensureRepo } from '../../projects/sources.js';
import { planChange } from '../../projects/plugin-plan.js';
import { npmPackagesOf, npmMissing } from '../../projects/plugin-npm.js';
import {
  addSetupNote, findSetupGuide, protectedNames, readAvailable, readInstalled, removeSetupNote,
} from '../../projects/plugins.js';
import { devStatus } from '../../projects/devserver.js';
import { getProjectRow } from '../../projects/store.js';

/*
 * Installs, updates or removes plugins of a project (docs/plugins.md).
 * Params: { projectId, add: [name], update: [name] | 'all', remove: [name] }.
 * Step keys are stable; progress inside `apply` is kept in job state so a resume
 * continues with the first plugin that has not been applied yet.
 */

const list = (v) => (Array.isArray(v) ? v : []);

/** Plans a change for a project from the current registry and cache. Shared with the API (preview). */
export function planForProject(row, settings, params) {
  return planChange({
    available: readAvailable(),
    installed: readInstalled(row),
    add: list(params.add),
    update: params.update === 'all' ? 'all' : list(params.update),
    remove: list(params.remove),
    protectedNames: protectedNames(row, settings),
  });
}

function describe(params) {
  const parts = [];
  if (list(params.add).length) parts.push(`install ${params.add.join(', ')}`);
  if (params.update === 'all') parts.push('update all plugins');
  else if (list(params.update).length) parts.push(`update ${params.update.join(', ')}`);
  if (list(params.remove).length) parts.push(`remove ${params.remove.join(', ')}`);
  return parts.join('; ');
}

export default {
  type: 'plugins-change',
  title: (p) => `Plugins: ${describe(p)}`,
  description: 'Install, update or remove plugins of a project',
  params: [
    { name: 'projectId', required: true, description: 'Studio project id' },
    { name: 'add', description: 'plugin names to install' },
    { name: 'update', description: 'plugin names to update, or "all"' },
    { name: 'remove', description: 'plugin names to remove (a separate change)' },
  ],
  validate(p) {
    if (!p.projectId) throw new Error('projectId is required');
    const row = getProjectRow(Number(p.projectId));
    if (!row) throw new Error(`Project ${p.projectId} not found`);
    if (row.status !== 'ready') throw new Error('The project is not ready yet.');
    if (!describe(p)) throw new Error('Nothing to do: name plugins to add, update or remove.');
  },
  steps: () => [
    {
      key: 'sources',
      title: 'Check org-plugins and plan the change',
      async run(ctx) {
        const row = project(ctx);
        // The shared cache as it is; newer packages come from "Check for updates" / Settings (docs/repositories.md).
        await ensureRepo(ctx, PLUGIN_SOURCE.name, ctx.settings[PLUGIN_SOURCE.setting]);
        const plan = planForProject(row, ctx.settings, ctx.params);
        if (plan.errors.length) throw new Error(plan.errors.join('\n'));
        plan.warnings.forEach((w) => ctx.warn(w));
        for (const a of plan.actions) {
          ctx.log(`${a.op.padEnd(7)} ${a.name} ${a.op === 'update' ? `${a.from} -> ${a.version}` : (a.version ?? a.from)}  (${a.reason})`);
        }
        ctx.setState('plan', plan);
      },
    },
    {
      key: 'composer_deps',
      title: 'Install PHP packages the plugins need (Composer)',
      async run(ctx) {
        const row = project(ctx);
        const packages = Object.entries(ctx.state.plan.composer).map(([pkg, constraint]) => `${pkg}:${constraint}`);
        if (!packages.length) return ctx.skip('no Composer packages required');
        await ctx.exec(ctx.settings.composer_bin, ['require', ...COMPOSER_FLAGS, ...packages], { cwd: row.dir, env: COMPOSER_ENV });
      },
    },
    {
      key: 'apply',
      title: 'Apply the plugin changes',
      async run(ctx) {
        const row = project(ctx);
        const done = new Set(ctx.state.applied ?? []);
        for (const a of ctx.state.plan.actions) {
          const id = `${a.op}:${a.name}`;
          if (done.has(id)) continue;
          if (a.op === 'install') {
            ctx.log(`Installing ${a.name} ${a.version}`);
            // --force: leftovers of an earlier removal (plugin:remove keeps a few root files) must not block a
            // reinstall. The CLI backs up what it overwrites under storage/app/plugins/backups.
            await artisan(ctx, row, ['plugin:install', a.zip, '--force', '--no-interaction']);
          } else if (a.op === 'update') {
            ctx.log(`Updating ${a.name} ${a.from} -> ${a.version}`);
            await artisan(ctx, row, ['plugin:update', a.zip, '--no-interaction']);
          } else {
            ctx.log(`Removing ${a.name} (files only; database tables and Composer packages are kept)`);
            // plugin:remove asks "Are you sure?" and, with --no-interaction, aborts with exit code 0.
            // Studio's own dialog already confirmed, so answer yes on stdin.
            await artisan(ctx, row, ['plugin:remove', a.name], { input: 'y\n' });
          }
          // The CLI can exit 0 without doing anything; trust the registry, not the exit code.
          const now = readInstalled(row).get(a.name);
          if (a.op === 'remove' && now) throw new Error(`"${a.name}" is still installed after plugin:remove. See the log above.`);
          if (a.op !== 'remove' && now?.version !== a.version) throw new Error(`"${a.name}" is at ${now?.version ?? 'nothing'} instead of ${a.version} after plugin:${a.op}. See the log above.`);
          done.add(id);
          ctx.setState('applied', [...done]);
        }
      },
    },
    {
      key: 'compile',
      title: 'Compile the plugin registry',
      async run(ctx) {
        await artisan(ctx, project(ctx), ['plugin:config:compile']);
      },
    },
    {
      key: 'migrate',
      title: 'Run database migrations',
      async run(ctx) {
        if (ctx.state.plan.actions.every((a) => a.op === 'remove')) return ctx.skip('only removals; tables are kept as they are');
        await artisan(ctx, project(ctx), ['migrate']);
      },
    },
    {
      key: 'npm_deps',
      title: 'Install npm packages the plugins need',
      async run(ctx) {
        const row = project(ctx);
        const wanted = npmPackagesOf(readAvailable(), ctx.state.plan.actions);
        if (!Object.keys(wanted).length) return ctx.skip('no npm packages declared by the plugins');
        const { absent, uninstalled } = npmMissing(row.dir, wanted);
        // webrium/console >= 2.4.0 writes the declared packages into package.json itself; an older one ignores the field.
        if (absent.length) {
          ctx.log(`package.json lacks ${absent.join(', ')} (webrium/console older than 2.4.0 does not add them): adding them with npm`);
          await ctx.exec(ctx.settings.npm_bin, ['install', '--save', '--no-audit', '--no-fund', ...absent.map((n) => `${n}@${wanted[n]}`)], { cwd: row.dir });
          return;
        }
        if (!uninstalled.length) return ctx.skip(`already installed: ${Object.keys(wanted).join(', ')}`);
        ctx.log(`Installing ${uninstalled.join(', ')} (declared by the plugins, listed in package.json)`);
        await ctx.exec(ctx.settings.npm_bin, ['install', '--no-audit', '--no-fund'], { cwd: row.dir });
      },
    },
    {
      key: 'build',
      title: 'Build the frontend',
      async run(ctx) {
        const row = project(ctx);
        const pkg = inDir(row, 'package.json');
        if (!fs.existsSync(pkg) || !readJson(pkg).scripts?.build) return ctx.skip('the project has no build script');
        const res = await ctx.exec(ctx.settings.npm_bin, ['run', 'build'], { cwd: row.dir, allowFail: true });
        if (res.code === 0) return;
        // Packages a plugin declares ("npm" in its definition) are installed by the npm_deps step. A package a definition
        // forgot to declare shows up here: Studio does not install packages guessed from a build error, it says what is missing.
        const missing = [...new Set([...`${res.stdout}\n${res.stderr}`.matchAll(/resolve import "([^".][^"]*)"/g)].map((m) => m[1]))];
        if (missing.length) {
          throw new Error(
            `The frontend build needs npm package(s) the site does not have: ${missing.join(', ')}. `
            + `The plugin definition should declare it (field "npm" in org-plugins). Check the package, run "npm install ${missing.join(' ')}" in ${row.dir}, then resume this job (it continues at the build step).`,
          );
        }
        throw new Error(`npm run build failed (exit code ${res.code}). See the log above.`);
      },
    },
    {
      key: 'setup_notes',
      title: 'Record setup guides for what Studio cannot do',
      async run(ctx) {
        const row = project(ctx);
        const installed = readInstalled(row);
        let count = 0;
        for (const a of ctx.state.plan.actions) {
          if (a.op === 'remove') {
            removeSetupNote(row.id, a.name);
          } else if (a.op === 'install') {
            const guide = findSetupGuide(row, a.name, installed.get(a.name)?.setup_guide);
            if (!guide) continue;
            addSetupNote(row.id, { plugin: a.name, version: a.version, guide });
            ctx.log(`Setup guide for ${a.name}: ${guide}`);
            count++;
          }
        }
        if (!count) ctx.log('No setup guides to follow up.');
      },
    },
    {
      key: 'verify',
      title: 'Check the site still responds',
      async run(ctx) {
        const row = project(ctx);
        if (!devStatus(row).running) return ctx.skip('the dev server is not running');
        const status = await httpStatus(`http://127.0.0.1:${row.port}/`, true);
        if (status >= 500) throw new Error(`GET / returned ${status}. Check the dev server log and the project's storage/logs.`);
        ctx.log(`GET / -> ${status}`);
      },
    },
  ],
};
