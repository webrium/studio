import { registerSettings, setSettingDefault } from '../settings.js';
import { registerJobType } from '../jobs/types/index.js';
import { addProjectType, registry } from './registry.js';
import { COMPOSER_ENV, COMPOSER_FLAGS, artisan, emptyDir, httpStatus, inDir, pdoRun, project, readJson, writeJson } from '../projects/helpers.js';
import { copyFromCache, cacheDir, syncRepo } from '../projects/sources.js';
import { applyEnv, parseEnvBlock, quoteEnvValue } from '../projects/env-file.js';
import { getProjectRow, getProjectSecret, iconPath, setProjectSecret, updateProjectMeta } from '../projects/store.js';
import { devStatus, startDevServer } from '../projects/devserver.js';
import { readInstalled } from '../projects/plugins.js';
import { createJob } from '../jobs/runner.js';

const KEY = /^[a-z][a-z0-9_]*$/;

/** Stable helpers for module steps (docs/modules.md, section 4). */
const lib = {
  project, inDir, readJson, writeJson, artisan, emptyDir, pdoRun, httpStatus,
  COMPOSER_ENV, COMPOSER_FLAGS,
  copyFromCache, cacheDir, syncRepo,
  applyEnv, parseEnvBlock, quoteEnvValue,
  getProjectRow, iconPath, updateProjectMeta, devStatus, getProjectSecret, setProjectSecret, readInstalled, startDevServer,
};

/**
 * Builds the `studio` object handed to a module. Everything it registers is tracked in
 * `owned` so the loader can undo it if the module fails.
 */
export function createStudioApi(manifest, dir, owned) {
  const name = manifest.name;

  return {
    name,
    dir,
    lib,
    settings: {
      add: (defs) => registerSettings(defs, name),
      setDefault: setSettingDefault,
    },
    jobs: {
      /** Creates a queued job of any registered type (the queue picks it up within a couple of seconds). */
      create: (type, params = {}, opts = {}) => createJob(type, params, opts),
      register(def) {
        registerJobType(def);
        owned.jobTypes.push(def.type);
      },
    },
    routes(plugin) {
      if (typeof plugin !== 'function') throw new Error('studio.routes() expects a Fastify plugin function');
      registry.routes.push({ module: name, plugin });
    },
    projectType(id, def = {}) {
      if (!def.title) throw new Error(`Project type "${id}" needs a title`);
      const type = addProjectType(id, def, name);
      const builder = {
        plugins(fn) {
          type.plugins.push(typeof fn === 'function' ? fn : () => fn);
          return builder;
        },
        repos(list) {
          for (const r of list) {
            if (!r?.name || !r?.setting) throw new Error('type.repos() entries need { name, setting }');
            type.repos.push(r);
          }
          return builder;
        },
        step(spec) {
          if (!KEY.test(spec?.key ?? '')) throw new Error(`Invalid step key: ${spec?.key}`);
          if (!!spec.after === !!spec.before) throw new Error(`Step "${spec.key}": give exactly one of "after" or "before"`);
          if (typeof spec.run !== 'function' || !spec.title) throw new Error(`Step "${spec.key}" needs a title and a run() function`);
          const { after, before, key, ...step } = spec;
          type.steps.push({ module: name, key: `${name}.${key}`, after, before, step });
          return builder;
        },
        env(fn) {
          type.env.push(fn);
          return builder;
        },
        checks(list) {
          type.checks.push(...list);
          return builder;
        },
        /**
         * What the zip export of this project type adds (docs/export.md); every field is optional:
         * { exclude: ['/path', ...], env: (ctx,row) => ({KEY: value}), notes: (ctx,row) => [markdown lines], check: async (ctx,row) => {} }
         */
        export(spec) {
          type.exports.push(spec ?? {});
          return builder;
        },
        /** Plugins that cannot be removed from projects of this type (names, or a function returning names). */
        protect(namesOrFn) {
          type.protect.push(...(typeof namesOrFn === 'function' ? [namesOrFn] : namesOrFn));
          return builder;
        },
      };
      return builder;
    },
  };
}
