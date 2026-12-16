/*
 * Registry of job types. A job type is a plain object:
 *
 *   {
 *     type: 'kebab-name',
 *     title: 'Shown in lists' | (params) => string,
 *     description: 'One line for the UI and `studio job types`',
 *     params: [{ name, required, description }],   // optional, documents CLI/API params
 *     validate(params) {},                         // optional, throw to reject
 *     lockKey(params, projectId) {},               // optional, default project:<id> or type:<type>
 *     steps(params) => [{ key, title, continueOnError?, run: async (ctx) => {} }],
 *   }
 *
 * Step keys must stay stable: resume matches finished steps by key.
 * See server/jobs/runner.js for the ctx API (log, warn, exec, skip, setState, signal, settings).
 * Modules add job types with studio.jobs.register (docs/modules.md).
 */
import systemCheck from './system-check.js';
import createProject from './create-project.js';
import pluginsChange from './plugins-change.js';
import refreshSources from './refresh-sources.js';
import exportProject from './export-project.js';

export const JOB_TYPES = {};

export function registerJobType(def) {
  if (!def?.type || !/^[a-z][a-z0-9-]*$/.test(def.type)) throw new Error(`Invalid job type name: ${def?.type}`);
  if (JOB_TYPES[def.type]) throw new Error(`Job type "${def.type}" already exists`);
  if (!def.title || typeof def.steps !== 'function') throw new Error(`Job type "${def.type}" needs a title and a steps() function`);
  JOB_TYPES[def.type] = def;
}

export function unregisterJobType(type) {
  delete JOB_TYPES[type];
}

registerJobType(systemCheck);
registerJobType(createProject);
registerJobType(pluginsChange);
registerJobType(refreshSources);
registerJobType(exportProject);
