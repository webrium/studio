import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MODULES_DIRS } from '../config.js';
import { unregisterSettings } from '../settings.js';
import { unregisterJobType } from '../jobs/types/index.js';
import { CORE_STEPS } from '../jobs/types/create-project.js';
import { STUDIO_API, registry } from './registry.js';
import { createStudioApi } from './api.js';
import { assembleSteps } from './pipeline.js';

let loaded = false;

/** Undoes everything a module registered. */
function removeContributions(name, owned) {
  for (const [id, type] of registry.types) if (type.module === name) registry.types.delete(id);
  registry.routes = registry.routes.filter((r) => r.module !== name);
  owned.jobTypes.forEach(unregisterJobType);
  unregisterSettings(name);
}

/**
 * Loads every module found in the module folders. A module that cannot load is recorded
 * with status "error" and its contributions are removed; Studio keeps running.
 * Safe to call more than once (later calls do nothing).
 */
export async function loadModules({ dirs = MODULES_DIRS } = {}) {
  if (loaded) return registry.modules;
  loaded = true;

  for (const root of dirs) {
    if (!fs.existsSync(root)) continue;
    const folders = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    for (const folder of folders) {
      const dir = path.join(root, folder);
      const manifestFile = path.join(dir, 'module.json');
      if (!fs.existsSync(manifestFile)) continue;

      const record = { name: folder, version: '', title: folder, description: '', dir, status: 'error', error: null };
      const owned = { jobTypes: [] };
      registry.modules.push(record);
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        Object.assign(record, { version: manifest.version ?? '', title: manifest.title ?? folder, description: manifest.description ?? '' });
        if (manifest.name !== folder || !/^[a-z][a-z0-9-]*$/.test(folder)) throw new Error(`module.json "name" must equal the folder name "${folder}"`);
        if (manifest.studioApi !== STUDIO_API) throw new Error(`built for module API ${manifest.studioApi}, this Studio provides ${STUDIO_API}`);
        if (registry.modules.some((m) => m !== record && m.name === folder)) throw new Error('a module with this name is already loaded');

        const entry = path.join(dir, 'server', 'index.js');
        if (!fs.existsSync(entry)) throw new Error('server/index.js is missing');
        const mod = await import(pathToFileURL(entry).href);
        if (typeof mod.default !== 'function') throw new Error('server/index.js must export a default function');
        await mod.default(createStudioApi(manifest, dir, owned));

        // The module's pipelines must assemble (anchors exist, keys are unique).
        for (const type of registry.types.values()) {
          if (type.module === folder) assembleSteps(CORE_STEPS, type.steps);
        }
        record.status = 'loaded';
      } catch (err) {
        record.status = 'error';
        record.error = err.message;
        removeContributions(folder, owned);
        console.error(`Module "${folder}" failed to load: ${err.message}`);
      }
    }
  }
  return registry.modules;
}

export const listModules = () => registry.modules.map(({ name, version, title, description, status, error }) => ({ name, version, title, description, status, error }));
