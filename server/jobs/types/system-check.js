import fs from 'node:fs/promises';
import path from 'node:path';
import { GIT_ENV } from '../../lib/git.js';
import { getSettings } from '../../settings.js';
import { listRepos } from '../../projects/repos.js';

const PHP_MIN = [8, 1];
const PHP_REQUIRED_EXT = ['pdo_mysql', 'mbstring', 'openssl', 'json', 'fileinfo'];
const PHP_RECOMMENDED_EXT = ['intl', 'curl', 'zip', 'gd'];


function versionAtLeast(version, [major, minor]) {
  const [a, b] = version.split('.').map(Number);
  return a > major || (a === major && b >= minor);
}

async function checkRepo(ctx, url) {
  if (!url) return ctx.skip('not configured');
  await ctx.exec(ctx.settings.git_bin, ['ls-remote', '--heads', url], { env: GIT_ENV, timeout: 150_000, quiet: true });
  ctx.log(`Reachable: ${url}`);
}

/** Checks that this machine has everything Studio needs to build a site. */
export default {
  type: 'system-check',
  title: 'System check',
  description: 'Checks PHP, Composer, Node, Git, MySQL, the projects folder and repository access.',
  lockKey: () => 'global:system-check',
  steps: () => [
    {
      key: 'php',
      title: 'PHP and extensions',
      continueOnError: true,
      async run(ctx) {
        const { stdout } = await ctx.exec(
          ctx.settings.php_bin,
          ['-r', 'echo PHP_VERSION, PHP_EOL, implode(",", array_map("strtolower", get_loaded_extensions())), PHP_EOL;'],
          { quiet: true, display: `${ctx.settings.php_bin} -r <version and extensions>` },
        );
        const [version, extLine = ''] = stdout.trim().split('\n');
        const exts = new Set(extLine.split(','));
        ctx.log(`PHP ${version}`);
        if (!versionAtLeast(version, PHP_MIN)) throw new Error(`PHP ${PHP_MIN.join('.')}+ is required`);
        const missingRec = PHP_RECOMMENDED_EXT.filter((e) => !exts.has(e));
        if (missingRec.length) ctx.warn(`Recommended extensions missing: ${missingRec.join(', ')}`);
        const missing = PHP_REQUIRED_EXT.filter((e) => !exts.has(e));
        if (missing.length) throw new Error(`Required extensions missing: ${missing.join(', ')}`);
      },
    },
    {
      key: 'composer',
      title: 'Composer',
      continueOnError: true,
      async run(ctx) {
        const { stdout } = await ctx.exec(ctx.settings.composer_bin, ['--version', '--no-ansi'], { quiet: true, env: { COMPOSER_NO_INTERACTION: '1' } });
        ctx.log(stdout.trim().split('\n')[0]);
      },
    },
    {
      key: 'node',
      title: 'Node.js and npm',
      continueOnError: true,
      async run(ctx) {
        const node = await ctx.exec(ctx.settings.node_bin, ['--version'], { quiet: true });
        const npm = await ctx.exec(ctx.settings.npm_bin, ['--version'], { quiet: true });
        ctx.log(`Node ${node.stdout.trim()}, npm ${npm.stdout.trim()}`);
      },
    },
    {
      key: 'git',
      title: 'Git',
      continueOnError: true,
      async run(ctx) {
        const { stdout } = await ctx.exec(ctx.settings.git_bin, ['--version'], { quiet: true });
        ctx.log(stdout.trim());
      },
    },
    {
      key: 'mysql',
      title: 'MySQL / MariaDB connection',
      continueOnError: true,
      async run(ctx) {
        const s = ctx.settings;
        // Credentials go through the environment, so they never appear in logs or `ps`.
        const code = `
          $dsn = sprintf('mysql:host=%s;port=%d', getenv('STUDIO_DB_HOST'), (int) getenv('STUDIO_DB_PORT'));
          try {
            $pdo = new PDO($dsn, getenv('STUDIO_DB_USER'), getenv('STUDIO_DB_PASS'), [PDO::ATTR_TIMEOUT => 5]);
            echo $pdo->query('SELECT VERSION()')->fetchColumn(), PHP_EOL;
          } catch (Throwable $e) { fwrite(STDERR, $e->getMessage() . PHP_EOL); exit(1); }
        `;
        const res = await ctx.exec(s.php_bin, ['-r', code], {
          display: `${s.php_bin} -r <PDO connection test>`,
          quiet: true,
          allowFail: true,
          timeout: 20_000,
          env: { STUDIO_DB_HOST: s.db_host, STUDIO_DB_PORT: String(s.db_port), STUDIO_DB_USER: s.db_username, STUDIO_DB_PASS: s.db_password },
        });
        if (res.code !== 0) throw new Error(`Cannot connect to ${s.db_host}:${s.db_port} as ${s.db_username}: ${res.stderr.trim()}`);
        ctx.log(`Connected to ${s.db_host}:${s.db_port}, server ${res.stdout.trim()}`);
      },
    },
    {
      key: 'projects_dir',
      title: 'Projects folder',
      continueOnError: true,
      async run(ctx) {
        const dir = ctx.settings.projects_dir;
        await fs.mkdir(dir, { recursive: true });
        const probe = path.join(dir, `.studio-write-test-${process.pid}`);
        await fs.writeFile(probe, 'ok');
        await fs.rm(probe);
        ctx.log(`Writable: ${dir}`);
      },
    },
    {
      key: 'skeleton',
      title: 'Webrium skeleton source',
      continueOnError: true,
      async run(ctx) {
        const s = ctx.settings;
        if (s.skeleton_repo) return checkRepo(ctx, s.skeleton_repo);
        const { stdout } = await ctx.exec(s.composer_bin, ['show', '--available', '--no-ansi', s.skeleton_package], {
          quiet: true,
          timeout: 90_000,
          env: { COMPOSER_NO_INTERACTION: '1' },
        });
        const versions = stdout.split('\n').find((l) => l.startsWith('versions'));
        ctx.log(`${s.skeleton_package} found${versions ? ` (${versions.trim()})` : ''}`);
      },
    },
    // Access to every shared repository (org-plugins plus what loaded modules need).
    ...listRepos(getSettings()).map((r) => ({
      key: `repo_${r.name.replace(/-/g, '_')}`,
      title: `Access: ${r.name} repository`,
      continueOnError: true,
      run: (ctx) => checkRepo(ctx, ctx.settings[r.setting]),
    })),
  ],
};
