import fs from 'node:fs';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { WEB_DIST } from './config.js';
import { SETTINGS_SCHEMA, getPublicSettings, updateSettings, SettingsError } from './settings.js';
import { ProjectError } from './projects/names.js';
import { listModules } from './modules/loader.js';
import { defaultProjectType, listProjectTypes, registry } from './modules/registry.js';
import {
  createProject, getProjectRow, iconPath, listProjectRows, presentProject, removeProjectRecord,
} from './projects/store.js';
import { startDevServer, stopDevServer } from './projects/devserver.js';
import { getSettings } from './settings.js';
import { markSetupDone, pluginOverview } from './projects/plugins.js';
import { planForProject } from './jobs/types/plugins-change.js';
import { listRepos } from './projects/repos.js';
import { deleteExport, exportPath, getExport, listExports } from './projects/exports.js';
import {
  createJob, getJob, getSteps, getLogs, listJobs, listJobTypes, resumeJob, cancelJob, JobError, TERMINAL,
} from './jobs/runner.js';

export function buildApp({ queue, logger = false } = {}) {
  // forceCloseConnections: open SSE streams must not block shutdown.
  const app = Fastify({ logger, forceCloseConnections: true });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof SettingsError || err instanceof JobError || err instanceof ProjectError) return reply.code(400).send({ error: err.message });
    if (err.validation) return reply.code(400).send({ error: err.message });
    req.log.error(err);
    return reply.code(500).send({ error: err.message || 'Internal error' });
  });

  const jobOr404 = (id, reply) => {
    const job = getJob(Number(id));
    if (!job) reply.code(404).send({ error: `Job ${id} not found` });
    return job;
  };

  const projectOr404 = (id, reply) => {
    const row = getProjectRow(Number(id));
    if (!row) reply.code(404).send({ error: `Project ${id} not found` });
    return row;
  };

  app.register(
    async (api) => {
      api.get('/health', async () => ({ ok: true, pid: process.pid }));

      // settings
      api.get('/settings', async () => ({
        schema: SETTINGS_SCHEMA.map(({ key, group, group_label: groupLabel, label, help, owner, type, default: def }) => ({
          key, group, group_label: groupLabel, label, help, owner, type, default: type === 'secret' ? '' : def,
        })),
        values: getPublicSettings(),
      }));
      api.put('/settings', async (req) => ({ values: updateSettings(req.body) }));

      // modules and project types
      api.get('/modules', async () => listModules());
      api.get('/project-types', async () => ({ default: defaultProjectType(), types: listProjectTypes() }));

      // projects
      api.get('/projects', async () => listProjectRows().map(presentProject));

      // The icon travels as base64 in the JSON body (PNG, 512x512), so no upload library is needed.
      api.post('/projects', { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
        const { project, job } = await createProject(req.body);
        queue?.drain();
        return reply.code(201).send({ project, job });
      });

      api.get('/projects/:id', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        return row && presentProject(row);
      });

      api.get('/projects/:id/icon', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        if (!row.has_icon || !fs.existsSync(iconPath(row.id))) return reply.code(404).send({ error: 'No icon' });
        return reply.header('Cache-Control', 'no-cache').type('image/png').send(fs.readFileSync(iconPath(row.id)));
      });

      api.post('/projects/:id/start', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        await startDevServer(row);
        return presentProject(getProjectRow(row.id));
      });

      api.post('/projects/:id/stop', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        await stopDevServer(row);
        return presentProject(getProjectRow(row.id));
      });

      // Removes the project from Studio only; its folder and database stay where they are.
      api.delete('/projects/:id', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        await stopDevServer(row);
        removeProjectRecord(row.id);
        return { ok: true, dir: row.dir, db_name: row.db_name };
      });

      // plugins of a project (docs/plugins.md)
      const readyProject = (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (row && row.status !== 'ready') {
          reply.code(400).send({ error: 'The project is not ready yet.' });
          return null;
        }
        return row;
      };
      api.get('/projects/:id/plugins', async (req, reply) => {
        const row = readyProject(req, reply);
        return row && pluginOverview(row, getSettings());
      });
      api.post('/projects/:id/plugins/plan', async (req, reply) => {
        const row = readyProject(req, reply);
        return row && planForProject(row, getSettings(), req.body ?? {});
      });
      api.post('/projects/:id/plugins', async (req, reply) => {
        const row = readyProject(req, reply);
        if (!row) return;
        const { add, update, remove } = req.body ?? {};
        const params = { projectId: row.id, add, update, remove };
        const plan = planForProject(row, getSettings(), params);
        if (plan.errors.length) return reply.code(400).send({ error: plan.errors.join(' ') });
        const job = createJob('plugins-change', params, { projectId: row.id });
        queue?.drain();
        return reply.code(201).send(job);
      });
      api.post('/projects/:id/plugins/refresh', async (req, reply) => {
        const row = readyProject(req, reply);
        if (!row) return;
        const job = createJob('refresh-sources', { repos: ['org-plugins'] });
        queue?.drain();
        return reply.code(201).send(job);
      });
      api.post('/projects/:id/plugins/setup/:name/done', async (req, reply) => {
        const row = readyProject(req, reply);
        if (!row) return;
        if (!markSetupDone(row.id, req.params.name)) return reply.code(404).send({ error: `No setup note for "${req.params.name}"` });
        return { ok: true };
      });

      // exports (docs/export.md)
      api.post('/projects/:id/export', async (req, reply) => {
        const row = readyProject(req, reply);
        if (!row) return;
        const job = createJob('export-project', { projectId: row.id }, { projectId: row.id });
        queue?.drain();
        return reply.code(201).send(job);
      });
      api.get('/projects/:id/exports', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        return row && listExports(row.id);
      });
      api.get('/projects/:id/exports/:eid/download', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        const exp = getExport(row.id, Number(req.params.eid));
        const file = exp && exportPath(row.slug, exp.file);
        if (!file || !fs.existsSync(file)) return reply.code(404).send({ error: 'Export not found' });
        return reply
          .header('Content-Type', 'application/zip')
          .header('Content-Disposition', `attachment; filename="${exp.file}"`)
          .header('Content-Length', fs.statSync(file).size)
          .send(fs.createReadStream(file));
      });
      api.delete('/projects/:id/exports/:eid', async (req, reply) => {
        const row = projectOr404(req.params.id, reply);
        if (!row) return;
        const exp = getExport(row.id, Number(req.params.eid));
        if (!exp) return reply.code(404).send({ error: 'Export not found' });
        deleteExport(row.slug, exp);
        return { ok: true };
      });

      // shared repository clones (docs/repositories.md)
      api.get('/repos', async () => listRepos(getSettings()).map(({ name, owner, url, info }) => ({ name, owner, url, info })));
      api.post('/repos/refresh', async (req, reply) => {
        const job = createJob('refresh-sources', { repos: req.body?.repos ?? [] });
        queue?.drain();
        return reply.code(201).send(job);
      });

      // jobs
      api.get('/job-types', async () => listJobTypes());

      api.get('/jobs', async (req) => {
        const { limit, status, type, project_id: projectId } = req.query;
        return listJobs({
          limit: Math.min(Number(limit) || 50, 500),
          status,
          type,
          projectId: projectId === undefined ? undefined : projectId === 'null' ? null : Number(projectId),
        });
      });

      api.post('/jobs', async (req, reply) => {
        const { type, params = {}, project_id: projectId = null } = req.body ?? {};
        const job = createJob(type, params, { projectId });
        queue?.drain();
        return reply.code(201).send(job);
      });

      api.get('/jobs/:id', async (req, reply) => {
        const job = jobOr404(req.params.id, reply);
        return job && { ...job, steps: getSteps(job.id) };
      });

      api.get('/jobs/:id/logs', async (req, reply) => {
        const job = jobOr404(req.params.id, reply);
        return job && getLogs(job.id, { after: Number(req.query.after) || 0, limit: Math.min(Number(req.query.limit) || 1000, 5000) });
      });

      api.post('/jobs/:id/resume', async (req, reply) => {
        if (!jobOr404(req.params.id, reply)) return;
        const job = resumeJob(Number(req.params.id));
        queue?.drain();
        return job;
      });

      api.post('/jobs/:id/cancel', async (req, reply) => {
        if (!jobOr404(req.params.id, reply)) return;
        return cancelJob(Number(req.params.id));
      });

      /*
       * Live job updates (Server-Sent Events). Reads from SQLite, so it also follows
       * jobs run by another process (the CLI). Events:
       *   log   -> array of new log rows
       *   job   -> job row with steps (sent when anything changes)
       *   end   -> job reached a terminal status; the stream closes
       */
      api.get('/jobs/:id/stream', (req, reply) => {
        const id = Number(req.params.id);
        if (!getJob(id)) return reply.code(404).send({ error: `Job ${id} not found` });

        reply.hijack();
        const res = reply.raw;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

        let after = Number(req.query.after) || 0;
        let lastSnapshot = '';
        let closed = false;

        const tick = () => {
          if (closed) return;
          let logs;
          do {
            logs = getLogs(id, { after, limit: 2000 });
            if (logs.length) {
              after = logs.at(-1).id;
              send('log', logs);
            }
          } while (logs.length === 2000);

          const job = { ...getJob(id), steps: getSteps(id) };
          const snapshot = JSON.stringify(job);
          if (snapshot !== lastSnapshot) {
            lastSnapshot = snapshot;
            send('job', job);
          }
          if (TERMINAL.has(job.status)) {
            send('end', { status: job.status });
            close();
          }
        };

        const timer = setInterval(tick, 400);
        const keepAlive = setInterval(() => !closed && res.write(': ping\n\n'), 15000);
        const close = () => {
          if (closed) return;
          closed = true;
          clearInterval(timer);
          clearInterval(keepAlive);
          res.end();
        };
        req.raw.on('close', close);
        tick();
      });
    },
    { prefix: '/api' },
  );

  // Routes added by modules, each under /api/modules/<name>.
  for (const { module, plugin } of registry.routes) {
    app.register(plugin, { prefix: `/api/modules/${module}` });
  }

  // Serve the built web UI (npm run build). In development Vite serves it instead.
  if (fs.existsSync(WEB_DIST)) {
    app.register(fastifyStatic, { root: WEB_DIST, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  return app;
}
