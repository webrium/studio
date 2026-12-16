import fs from 'node:fs';
import path from 'node:path';
import { GIT_ENV } from '../../lib/git.js';
import { applyEnv, parseEnvBlock, quoteEnvValue } from '../../projects/env-file.js';
import { PLUGIN_SOURCE, cacheDir, ensureRepo, resolvePlugins } from '../../projects/sources.js';
import { startDevServer } from '../../projects/devserver.js';
import { markReady } from '../../projects/store.js';
import {
  COMPOSER_ENV, COMPOSER_FLAGS, artisan, emptyDir, httpStatus, inDir, pdoRun, project,
} from '../../projects/helpers.js';
import { CORE_TYPE, getProjectType } from '../../modules/registry.js';
import { assembleSteps } from '../../modules/pipeline.js';

/*
 * Builds a new Webrium project. These are the generic steps; a project type (a module,
 * see docs/modules.md) adds its own steps, `.env` values, plugins and HTTP checks.
 * The NitroCode/cms specifics live in modules/nitrocode.
 *
 * Every step is safe to run again after a failure: it checks what already exists and
 * finishes the job, or (for the framework install) clears the folder this job itself
 * created. Finished steps are skipped on resume.
 */

const unique = (list) => [...new Set(list)];

/** Core steps, in order. Their keys are the anchors modules attach to (docs/modules.md, section 5). */
export const CORE_STEPS = [
  {
    key: 'prepare',
    title: 'Check MySQL, database name and project folder',
    async run(ctx) {
      const row = project(ctx);
      const out = await pdoRun(
        ctx,
        `$n = getenv('STUDIO_NEW_DB');
         $e = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?'); $e->execute([$n]);
         $t = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?'); $t->execute([$n]);
         echo (int) $e->fetchColumn(), ',', (int) $t->fetchColumn();`,
        { STUDIO_NEW_DB: row.db_name },
      );
      const [exists, tables] = out.split(',').map(Number);
      if (exists && tables > 0) {
        throw new Error(`Database "${row.db_name}" already exists and has ${tables} table(s). Studio never reuses or drops a database; choose another short name.`);
      }
      ctx.log(`MySQL reachable; database "${row.db_name}" ${exists ? 'exists and is empty' : 'does not exist yet'}.`);

      if (fs.existsSync(row.dir) && fs.readdirSync(row.dir).length) throw new Error(`The folder ${row.dir} already exists and is not empty.`);
      fs.mkdirSync(row.dir, { recursive: true });
      ctx.log(`Project folder: ${row.dir} (type: ${row.kind})`);
    },
  },
  {
    key: 'sources',
    title: 'Check the repository cache and plan plugins',
    async run(ctx) {
      const row = project(ctx);
      const type = getProjectType(row.kind);
      const names = unique([...type.plugins.flatMap((fn) => fn(ctx.settings)), ...ctx.settings.default_plugins]);

      // The plugin source is only needed when plugins are requested.
      const repos = names.length ? [PLUGIN_SOURCE] : [];
      for (const repo of type.repos) if (!repos.some((r) => r.name === repo.name)) repos.push(repo);
      for (const repo of repos) {
        await ensureRepo(ctx, repo.name, ctx.settings[repo.setting]);
      }

      const plan = names.length ? resolvePlugins(cacheDir(PLUGIN_SOURCE.name), names) : { plugins: [], composer: {} };
      ctx.setState('plan', plan);
      ctx.log(`Plugins (install order): ${plan.plugins.map((p) => `${p.name} ${p.version}`).join(', ') || 'none'}`);
      ctx.log(`Composer packages: ${Object.entries(plan.composer).map(([k, v]) => `${k}:${v}`).join(', ') || 'none'}`);
    },
  },
  {
    key: 'skeleton',
    title: 'Install the Webrium framework',
    async run(ctx) {
      const row = project(ctx);
      const s = ctx.settings;
      emptyDir(row.dir); // leftovers of an earlier, interrupted attempt of this same job
      fs.mkdirSync(row.dir, { recursive: true });

      if (s.skeleton_repo) {
        await ctx.exec(s.git_bin, ['clone', '--quiet', s.skeleton_repo, row.dir], { env: GIT_ENV });
        await ctx.exec(s.composer_bin, ['install', ...COMPOSER_FLAGS], { cwd: row.dir, env: COMPOSER_ENV });
      } else {
        await ctx.exec(s.composer_bin, ['create-project', s.skeleton_package, row.dir, '--prefer-dist', ...COMPOSER_FLAGS], {
          cwd: path.dirname(row.dir),
          env: COMPOSER_ENV,
        });
      }
      for (const required of ['vendor/autoload.php', 'webrium', 'public/index.php']) {
        if (!fs.existsSync(inDir(row, required))) throw new Error(`The framework install is incomplete: ${required} is missing.`);
      }
    },
  },
  {
    key: 'git_init',
    title: 'Initialize the Git repository',
    async run(ctx) {
      const row = project(ctx);
      if (fs.existsSync(inDir(row, '.git'))) return ctx.skip('already a Git repository');
      await ctx.exec(ctx.settings.git_bin, ['init', '--quiet', '-b', 'main'], { cwd: row.dir });
    },
  },
  {
    key: 'composer_deps',
    title: 'Install plugin PHP dependencies (Composer)',
    async run(ctx) {
      const row = project(ctx);
      const packages = Object.entries(ctx.state.plan.composer).map(([pkg, constraint]) => `${pkg}:${constraint}`);
      if (!packages.length) return ctx.skip('no Composer packages required');
      // Before the plugins: Composer may regenerate the `webrium` executable.
      await ctx.exec(ctx.settings.composer_bin, ['require', ...COMPOSER_FLAGS, ...packages], { cwd: row.dir, env: COMPOSER_ENV });
    },
  },
  {
    key: 'plugins_install',
    title: 'Install plugins',
    async run(ctx) {
      const row = project(ctx);
      if (!ctx.state.plan.plugins.length) return ctx.skip('no plugins requested');
      const done = new Set(ctx.state.installed ?? []);
      for (const plugin of ctx.state.plan.plugins) {
        if (done.has(plugin.name)) continue;
        ctx.log(`Installing ${plugin.name} ${plugin.version}`);
        await artisan(ctx, row, ['plugin:install', plugin.zip, '--force']);
        done.add(plugin.name);
        ctx.setState('installed', [...done]);
      }
      await artisan(ctx, row, ['plugin:config:compile']);
    },
  },
  {
    key: 'env',
    title: 'Write the .env file',
    async run(ctx) {
      const row = project(ctx);
      const s = ctx.settings;
      const type = getProjectType(row.kind);
      const envFile = inDir(row, '.env');

      let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : fs.existsSync(inDir(row, '.env.example')) ? fs.readFileSync(inDir(row, '.env.example'), 'utf8') : '';
      const existing = new Map(parseEnvBlock(text));

      // 1. defaults from the type's modules (only for keys the project does not have)
      // 2. database values decided by Studio
      // 3. values from the type's modules (always set)
      const updates = new Map();
      const contributions = [];
      for (const fn of type.env) contributions.push((await fn(ctx, row, { existing })) ?? {});
      for (const c of contributions) {
        for (const [key, value] of Object.entries(c.defaults ?? {})) if (!existing.has(key)) updates.set(key, value);
      }
      const database = { DB_HOST: s.db_host, DB_PORT: String(s.db_port), DB_DATABASE: row.db_name, DB_USERNAME: s.db_username, DB_PASSWORD: s.db_password };
      for (const [key, value] of Object.entries(database)) updates.set(key, quoteEnvValue(value));
      for (const c of contributions) for (const [key, value] of Object.entries(c.values ?? {})) updates.set(key, value);

      text = applyEnv(text, updates, 'Added by WebriumStudio');
      fs.writeFileSync(envFile, text);
      fs.chmodSync(envFile, 0o600); // holds the database password
      ctx.log(`.env written (${updates.size} values set; database ${row.db_name} on ${s.db_host}:${s.db_port}).`);
    },
  },
  {
    key: 'npm_install',
    title: 'Install frontend dependencies (npm)',
    async run(ctx) {
      const row = project(ctx);
      const { npm_bin: npm, node_bin: node } = ctx.settings;
      const install = () => ctx.exec(npm, ['install', '--no-audit', '--no-fund'], { cwd: row.dir });
      // npm can silently skip optional native packages (a failed download, or a damaged cache or lockfile).
      // Vite then cannot build, so check that Rollup loads before going on.
      const healthy = async () => (await ctx.exec(node, ['-e', "require('rollup')"], { cwd: row.dir, allowFail: true, quiet: true })).code === 0;

      let ok = false;
      try {
        await install();
        ok = await healthy();
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        ctx.warn(`npm install failed: ${err.message}`);
      }
      if (!ok) {
        ctx.warn('npm did not install everything (known npm optional-dependency problem). Reinstalling from a clean state...');
        fs.rmSync(inDir(row, 'node_modules'), { recursive: true, force: true });
        fs.rmSync(inDir(row, 'package-lock.json'), { force: true });
        await install();
        if (!(await healthy())) throw new Error('npm could not install the Rollup native package even after a clean reinstall. Check the network and the npm cache (`npm cache verify`), then resume.');
      }
    },
  },
  {
    key: 'init',
    title: 'Initialize runtime folders',
    run: (ctx) => artisan(ctx, project(ctx), ['init']),
  },
  {
    key: 'database',
    title: 'Create the database',
    async run(ctx) {
      const row = project(ctx);
      await pdoRun(
        ctx,
        `$d = str_replace(chr(96), '', getenv('STUDIO_NEW_DB'));
         $pdo->exec('CREATE DATABASE IF NOT EXISTS ' . chr(96) . $d . chr(96) . ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');`,
        { STUDIO_NEW_DB: row.db_name },
      );
      ctx.log(`Database "${row.db_name}" is ready.`);
    },
  },
  { key: 'migrate', title: 'Run migrations', run: (ctx) => artisan(ctx, project(ctx), ['migrate']) },
  {
    key: 'seed',
    title: 'Run seeders',
    async run(ctx) {
      const row = project(ctx);
      const dir = inDir(row, 'database', 'seeders');
      const hasSeeders = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.php'));
      if (!hasSeeders) return ctx.skip('the project has no seeders');
      await artisan(ctx, row, ['db:seed']);
    },
  },
  {
    key: 'build',
    title: 'Build the frontend',
    async run(ctx) {
      const row = project(ctx);
      await ctx.exec(ctx.settings.npm_bin, ['run', 'build'], { cwd: row.dir });
      if (!fs.existsSync(inDir(row, 'public', 'build', '.vite', 'manifest.json'))) {
        throw new Error('The build finished but public/build/.vite/manifest.json is missing.');
      }
    },
  },
  {
    key: 'serve',
    title: 'Start the dev server and verify the site',
    async run(ctx) {
      const row = project(ctx);
      const type = getProjectType(row.kind);
      await startDevServer(row);
      const base = `http://127.0.0.1:${row.port}`;
      const checks = [{ path: '/', expect: 200 }, ...type.checks];
      const failures = [];
      for (const check of checks) {
        const status = await httpStatus(base + check.path, check.follow);
        ctx.log(`GET ${check.path} -> ${status} (expected ${check.expect})`);
        if (status !== check.expect) failures.push(`${check.path} returned ${status}, expected ${check.expect}`);
      }
      if (failures.length) throw new Error(`Verification failed: ${failures.join('; ')}. See storage/logs in the project.`);
    },
  },
  {
    key: 'finalize',
    title: 'Mark the project ready',
    run(ctx) {
      markReady(project(ctx).id);
      ctx.log('Project is ready.');
    },
  },
];

export default {
  type: 'create-project',
  title: (params) => `Create project #${params.projectId}`,
  description: 'Installs the framework, plugins and database of a new site, plus the steps of its project type.',
  params: [{ name: 'projectId', required: true, description: 'Studio project id' }],
  validate(params) {
    params.projectId = Number(params.projectId);
  },
  // Creations never run in parallel: they share composer/npm caches and the repository cache.
  lockKey: () => 'global:create-project',

  steps: (params) => assembleSteps(CORE_STEPS, getProjectType(params.kind ?? CORE_TYPE).steps),
};
