import fs from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';
import { inDir, project, readJson } from '../../projects/helpers.js';
import { getProjectRow } from '../../projects/store.js';
import { getProjectType } from '../../modules/registry.js';
import { EXPORTS_DIR, addExport, exportDir, stageDir } from '../../projects/exports.js';
import { envTemplate, exportNotes, makeClassifier, runtimeDirs } from '../../projects/export-rules.js';

/*
 * Turns a project into one deployable zip (docs/export.md). The project itself is only
 * built, never modified: files are copied to a stage folder, checked, and zipped from there.
 */

const GIT_KEEP = '.gitkeep';
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

const typeExports = (row) => getProjectType(row.kind).exports;
const excludes = (row) => typeExports(row).flatMap((e) => e.exclude ?? []);

/** Walks `root`, yielding { rel, abs, dir, mode } for what the classifier allows; folders in "structure" mode get a .gitkeep. */
function* walk(root, classify, warn, rel = '') {
  const abs = path.join(root, rel);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    const childAbs = path.join(root, childRel);
    if (entry.isSymbolicLink()) {
      warn(`Skipped symlink: ${childRel}`);
      continue;
    }
    const isDir = entry.isDirectory();
    if (!isDir && !entry.isFile()) continue;
    const verdict = classify(childRel, isDir);
    if (verdict === 'skip') continue;
    if (isDir) {
      yield { rel: childRel, abs: childAbs, dir: true };
      yield* walk(root, classify, warn, childRel);
    } else {
      yield { rel: childRel, abs: childAbs, dir: false };
    }
  }
}

function* walkFiles(dir, rel = '') {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) yield* walkFiles(dir, childRel);
    else if (entry.isFile()) yield childRel;
  }
}

export default {
  type: 'export-project',
  title: (p) => `Export project #${p.projectId}`,
  description: 'Build a project and write a deployable zip (vendor included, secrets and dev files left out)',
  params: [{ name: 'projectId', required: true, description: 'Studio project id' }],
  validate(p) {
    const row = getProjectRow(Number(p.projectId));
    if (!row) throw new Error(`Project ${p.projectId} not found`);
    if (row.status !== 'ready') throw new Error('The project is not ready yet.');
  },
  steps: () => [
    {
      key: 'prepare',
      title: 'Check the project',
      async run(ctx) {
        const row = project(ctx);
        if (!fs.existsSync(inDir(row, 'vendor', 'autoload.php'))) throw new Error('The project has no vendor/ folder; run composer install in it first.');
        fs.mkdirSync(exportDir(row.slug), { recursive: true });
        // A failed export keeps its stage so it can be resumed; stages nobody came back to within 3 days are removed.
        const stages = path.join(EXPORTS_DIR, '.stage');
        if (fs.existsSync(stages)) {
          for (const d of fs.readdirSync(stages)) {
            const full = path.join(stages, d);
            if (Date.now() - fs.statSync(full).mtimeMs > 3 * 24 * 3600 * 1000) fs.rmSync(full, { recursive: true, force: true });
          }
        }
        ctx.log(`Project ${row.slug} (${row.kind}); exports go to ${exportDir(row.slug)}`);
      },
    },
    {
      key: 'build',
      title: 'Build the frontend',
      async run(ctx) {
        const row = project(ctx);
        const pkg = inDir(row, 'package.json');
        if (!fs.existsSync(pkg) || !readJson(pkg).scripts?.build) return ctx.skip('the project has no build script');
        await ctx.exec(ctx.settings.npm_bin, ['run', 'build'], { cwd: row.dir });
        for (const e of typeExports(row)) await e.check?.(ctx, row);
      },
    },
    {
      key: 'stage',
      title: 'Copy the files that belong in the package',
      async run(ctx) {
        const row = project(ctx);
        const stage = stageDir(ctx.job.id);
        fs.rmSync(stage, { recursive: true, force: true });
        fs.mkdirSync(stage, { recursive: true });
        const classify = makeClassifier({ exclude: excludes(row) });
        let files = 0;
        for (const item of walk(row.dir, classify, (m) => ctx.warn(m))) {
          const dest = path.join(stage, item.rel);
          if (item.dir) {
            fs.mkdirSync(dest, { recursive: true });
            continue;
          }
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(item.abs, dest);
          fs.chmodSync(dest, fs.statSync(item.abs).mode & 0o777);
          files++;
        }
        // Runtime folders the framework expects, even when the project had none yet.
        for (const dir of runtimeDirs(excludes(row))) {
          fs.mkdirSync(path.join(stage, dir), { recursive: true });
          const keep = path.join(stage, dir, GIT_KEEP);
          if (!fs.existsSync(keep)) fs.writeFileSync(keep, '');
        }
        ctx.setState('stage', stage);
        ctx.log(`Staged ${files} files in ${stage}`);
      },
    },
    {
      key: 'files',
      title: 'Write the production env template and deployment notes',
      async run(ctx) {
        const row = project(ctx);
        const stage = ctx.state.stage;
        const envFile = inDir(row, '.env');
        const overrides = Object.assign({}, ...(await Promise.all(typeExports(row).map((e) => e.env?.(ctx, row) ?? {}))));
        const { text, blanked, secretValues } = envTemplate(fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '', overrides);
        fs.writeFileSync(path.join(stage, '.env.production.example'), text);
        // A value the project's own example files already contain (e.g. a default MAILER_DSN) is a placeholder, not a secret.
        const examples = fs.readdirSync(row.dir).filter((f) => /example/i.test(f)).map((f) => inDir(row, f)).filter((f) => fs.statSync(f).isFile())
          .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
        ctx.setState('secretValues', secretValues.filter((s) => !examples.includes(s.value)));
        const extra = (await Promise.all(typeExports(row).map((e) => e.notes?.(ctx, row) ?? []))).flat();
        fs.writeFileSync(path.join(stage, 'STUDIO_EXPORT.md'), exportNotes({ project: row, blanked, extra, generatedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') }));
        ctx.log(`.env.production.example written; ${blanked.length} secret/credential value(s) left blank: ${blanked.join(', ') || 'none'}`);

        const composer = inDir(row, 'composer.json');
        if (fs.existsSync(composer) && Object.keys(readJson(composer)['require-dev'] ?? {}).length) {
          ctx.warn('composer.json has require-dev packages; vendor/ is copied as installed and contains them. Run "composer install --no-dev" on the server or in a clean copy if that matters.');
        }
      },
    },
    {
      key: 'verify',
      title: 'Check the package for leftovers and secrets',
      async run(ctx) {
        const stage = ctx.state.stage;
        for (const must of ['vendor/autoload.php', 'public/index.php']) {
          if (!fs.existsSync(path.join(stage, must))) throw new Error(`The package has no ${must}.`);
        }
        for (const must of ['.env', 'node_modules', 'system-docs', 'org-plugins', 'storage/app/org-plugins']) {
          if (fs.existsSync(path.join(stage, must))) throw new Error(`The package contains ${must}, which must not be exported.`);
        }
        // Long secret values from the development .env must not appear anywhere (short ones match too much to be useful).
        const needles = (ctx.state.secretValues ?? []).map((s) => ({ key: s.key, buf: Buffer.from(s.value) }));
        let scanned = 0;
        for (const rel of walkFiles(stage)) {
          const abs = path.join(stage, rel);
          if (fs.statSync(abs).size > 5 * 1024 * 1024) continue;
          const data = fs.readFileSync(abs);
          scanned++;
          const hit = needles.find((n) => data.includes(n.buf));
          if (hit) throw new Error(`${rel} contains the value of ${hit.key} from the development .env. Remove it from the project or add it to the exclusions, then export again.`);
        }
        ctx.log(`Scanned ${scanned} files against ${needles.length} secret value(s).`);
        await ctx.exec(ctx.settings.php_bin, ['-l', 'public/index.php'], { cwd: stage });
      },
    },
    {
      key: 'zip',
      title: 'Write the zip file',
      async run(ctx) {
        const row = project(ctx);
        const stage = ctx.state.stage;
        const dir = exportDir(row.slug);
        fs.mkdirSync(dir, { recursive: true });
        const name = `${row.slug}-${stamp()}.zip`;
        const target = path.join(dir, name);
        const part = `${target}.part`;

        const zip = new yazl.ZipFile();
        let count = 0;
        for (const rel of walkFiles(stage)) {
          const abs = path.join(stage, rel);
          zip.addFile(abs, rel, { mode: fs.statSync(abs).mode });
          count++;
        }
        const done = new Promise((resolve, reject) => {
          const out = fs.createWriteStream(part);
          out.on('close', resolve);
          out.on('error', reject);
          zip.outputStream.on('error', reject);
          zip.outputStream.pipe(out);
        });
        zip.end();
        await done;
        fs.renameSync(part, target);
        const size = fs.statSync(target).size;
        addExport(row.id, { file: name, size, files: count, jobId: ctx.job.id });
        ctx.setState('zip', target);
        ctx.log(`${target}  (${count} files, ${(size / 1024 / 1024).toFixed(1)} MB)`);
      },
    },
    {
      key: 'cleanup',
      title: 'Remove the stage folder',
      async run(ctx) {
        fs.rmSync(stageDir(ctx.job.id), { recursive: true, force: true });
      },
    },
  ],
};
