# Studio modules: technical design

Status: design for the "modules" phase (between phase 1 and phase 2). Keep this file in
step with the code: when the module API changes, change it here first.

## 1. Goal

Studio has two layers:

- **Core**: everything that works for any Webrium project, whatever system is built on it.
  Someone with their own plugins and CMS can use Studio without any NitroCode part.
- **Modules**: features specific to one system. The NitroCode/`cms` features (cms setup,
  client plugin, colours, Nitro Design page builder, NitroApi) are the first
  module, `nitrocode`. A module is a folder that can later live in its own repository.

Principles: the core knows nothing about `cms`; a module only uses the documented API;
the API stays small and grows when a real module needs more; a broken module never stops
Studio from starting.

## 2. What belongs where

| Core | `nitrocode` module |
| --- | --- |
| Settings storage, jobs (steps, logs, resume, cancel), CLI, HTTP API, web shell | Settings for its own repositories and default plugins |
| Projects: brand, icon, list, record, dev server start/stop | Project type `nitrocode` (naming of the client plugin and theme) |
| Plain Webrium project: skeleton, Composer, plugins from the plugin source, `.env` database values, npm, database, migrate, seed, build, serve | Wiring `cms` into the site: `public/index.php` edits, cms `.env` values, `cms.frontend.json` and Vite config |
| Plugin source (org-plugins layout: `definitions/`, `dist/`): planning, dependency order, Composer packages | Developer repositories (system-docs, Webrium docs), `.webrium.conf.json` |
| Plugin management (phase 2), zip export (phase 3) | Client plugin skeleton, site README, cms build and HTTP checks |
| | Later: colours, Nitro Design (phases 4 and 7) |

## 3. Anatomy of a module

```text
modules/<name>/
  module.json        manifest
  server/index.js    default export: function (studio) { ... }
  web/index.js       default export: UI contributions (optional)
```

`module.json`:

```json
{ "name": "nitrocode", "version": "0.1.0", "title": "NitroCode", "description": "...", "studioApi": 1 }
```

`name` must equal the folder name (`^[a-z][a-z0-9-]*$`). `studioApi` is the module API
version; Studio refuses modules built for another version and lists them as failed.
Modules are loaded when the server or CLI starts; web parts are compiled into the UI by
`npm run build` (restart and rebuild after adding or changing a module).

## 4. Server API (`studio` object)

| Call | Purpose |
| --- | --- |
| `studio.settings.add([{ key, group, group_label, type, default, label, help }])` | New settings (shown in Settings under the group). Keys must be unique. |
| `studio.settings.setDefault(key, value)` | Change the default of an existing setting. |
| `studio.jobs.register(jobType)` | New job type (same shape as `server/jobs/types/*`). |
| `studio.routes(async (app) => {})` | Fastify plugin mounted at `/api/modules/<name>`. |
| `studio.projectType(id, { title, description, meta })` | Declares a project type and returns its builder (below). `meta(brand, names)` returns the module's data stored on the project (`project.meta`). |
| `studio.lib` | Helpers for steps: `inDir`, `readJson`, `writeJson`, `artisan`, `copyFromCache`, env file helpers, `iconPath`, `getProjectRow`, `updateProjectMeta`, `devStatus`, `getProjectSecret`, `setProjectSecret`, `readInstalled`, `startDevServer`. `studio.jobs.create(type, params, {projectId})` starts a job. |

Project type builder (everything applies only to projects of that type):

| Call | Purpose |
| --- | --- |
| `type.plugins((settings) => ['cms', ...])` | Plugins to install (dependencies are resolved from the plugin source). |
| `type.repos([{ name, setting }])` | Repositories to keep in the cache (refreshed by the `sources` step). |
| `type.step({ key, title, after \| before, run, continueOnError })` | Adds a step to the create pipeline (section 5). |
| `type.env(async (ctx, project) => ({ defaults, values }))` | `.env` entries: `defaults` only when missing, `values` always set. |
| `type.checks([{ path, expect, follow }])` | HTTP checks added to the final verification. |

Core registers the type `webrium` (plain project). If a module declares a type, it becomes
the default in the new-project form.

## 5. Create pipeline and types

The `create-project` job assembles its steps from the core list plus the steps the
project's type added. Core steps and their keys:

```text
prepare, sources, skeleton, git_init, composer_deps, plugins_install, env,
npm_install, init, database, migrate, seed, build, serve, finalize
```

Module steps are placed with `after` or `before` a step key (core keys, or a key of the
same module). Several steps at one anchor keep their registration order. A module key is
stored as `<module>.<key>` so keys never collide. The `nitrocode` steps are:

```text
plugins_install -> nitrocode.bootstrap
env             -> nitrocode.frontend_config            (the cms .env values come from type.env)
seed            -> nitrocode.dev_repos -> nitrocode.client_plugin -> nitrocode.readme
build           -> nitrocode.verify_build
```

Rules for every step (core or module): re-runnable after a partial failure; never delete
anything it did not create; no secrets in logs or command arguments; stable keys (resume
matches finished steps by key). Data shared between steps goes in `ctx.state`; the plugin
plan is `ctx.state.plan`.

The project row stores `kind` (type id) and `meta` (JSON from the type). The job gets the
type from the project, so resume uses the same pipeline. If the module that owns a type is
missing at resume time, the job fails with a clear message.

## 6. UI contributions (`web/index.js`)

```js
export default {
  slots: { 'project.panels': [{ component, types: ['nitrocode'], order: 10 }] },
  routes: [{ path: 'design/:id', component }],          // mounted at /m/<module>/...
  nav: [{ to: '/m/nitrocode/...', label: 'Design', icon: 'M...' }],
};
```

Slots now: `project.panels` (props: `project`). More slots are added when needed. Module
components may import core code through `@/` (api, components) and are built with the same
Vite and Tailwind setup (`@modules` alias; `@source` for Tailwind).

## 7. Loading and failure

1. Scan `modules/*/module.json`; check name, `studioApi`.
2. Import `server/index.js` and call it with a fresh `studio` object.
3. After all modules are loaded, build every project type's pipeline once; a type whose
   anchors do not exist is rejected.
4. A module that throws, or has an invalid manifest or pipeline, is marked `error` with the
   message (visible in Settings and `studio modules`); its contributions are not applied.

### UI rule for modules

Module UI code follows the same dialog rule as the core: no `window.alert/confirm/prompt`.
Import the helpers from `@/dialogs.js` (`confirmDialog`, `messageDialog`, `toast`, built on
SweetAlert2). Use established libraries for UI needs (dialogs, toasts, drag and drop, charts)
instead of writing them by hand; a module may add a dependency to the Studio `package.json`
when it needs one, because the web entry is bundled at build time.

## 8. Not in this phase

Module-owned database tables (migrations), event hooks, enable/disable switches, installing
modules from the UI, module version ranges. They are added when Nitro Design needs them.

## 9. Delivery of this phase

1. Core refactor: mutable registries for settings, job types and project types; pipeline
   assembly; project `kind` and `meta`; generic `create-project`.
2. Module loader and the `studio` API; `/api/modules`, `/api/project-types`; CLI support.
3. `modules/nitrocode` with the steps and settings moved out of the core.
4. UI shell: slots, module nav and routes, dynamic settings groups, type picker, module list.
5. Tests: create a plain `webrium` project and a `nitrocode` project end to end; a module
   with a bad manifest and one with a bad anchor must be reported without breaking Studio.
