# Plugin management (phase 2)

Short technical design. Plugin management is part of the **generic core**: it works for any
Webrium project that uses the plugin system and an `org-plugins` style repository. Rules that
only make sense for one kind of site (for example "`cms` can never be removed") are supplied by
the project type (see `docs/modules.md`).

## 1. What the user can do

For a ready project: see installed plugins (version, status, newer version available, who
requires them), install plugins, update one or all, remove one, and see the setup steps that
Studio could not do itself.

## 2. Facts this relies on (verified on a generated site)

- Installed plugins: `storage/app/plugins/plugins.json` -> `installed[]` with `name`, `version`,
  `status`, `description`, `installed_at`, `meta.installation` (`setup_guide`, `route_files`,
  `migrations_command`, `build_command`). Studio reads this file; it never parses the text output
  of `plugin:list`.
- Available plugins: the cached `org-plugins` repository (`definitions/{name}.json`,
  `dist/{name}-v{version}.zip`, newest wins). `require` keys with a "/" are Composer packages, the
  rest are plugin dependencies (`webrium` is the framework).
- CLI: `plugin:install <zip>`, `plugin:update <zip>` (refuses same or older version without
  `--force`), `plugin:remove <name>` (removes the plugin's files, keeps a backup under
  `storage/app/plugins/backups`), `plugin:config:compile`, `migrate`, `npm run build`.
- Plugins ship their own `*_SETUP.md` (at the project root or under
  `system-docs/other-plugins-docs/{name}/`). It lists steps like "create a shop page", "review
  shipping methods", "configure the gateway". Those are for a human or Claude Code.

## 3. Rules

0. **One shared plugin source.** `org-plugins` is cloned once into Studio (`data/cache/repos/org-plugins`)
   and every project installs from it. It is never copied into a project. A project only holds the
   plugins it has installed and, for `nitrocode`, its own client plugin definition in
   `storage/app/org-plugins/definitions/`.

1. Dependencies first. Installing a plugin also installs missing plugin dependencies. If an
   installed dependency is older than the `require` constraint, it is updated (the newest package
   must satisfy the constraint, else the plan fails with a clear message).
2. Removal is blocked when another installed plugin requires it (the message names them) or when
   the project type protects it (`nitrocode` protects `cms`).
3. **Database tables are never dropped** and Composer packages are never removed. Removing a
   plugin removes its files only. The confirmation dialog says so.
4. Never modify plugin files by hand; only the plugin CLI changes them. Install uses `--force`
   because `plugin:remove` leaves a few root files (setup guide, plugin guide) that would block a
   reinstall; the CLI backs up whatever it overwrites. `plugin:remove` asks "Are you sure?" and,
   with `--no-interaction`, aborts with exit code 0, so Studio answers `y` on stdin (its own
   dialog already confirmed) and, after every action, checks the registry instead of trusting
   the exit code.
5. A change is planned and validated before anything runs (`POST .../plugins/plan`); the UI shows
   the plan (plugins added because of dependencies, updates) and asks for confirmation.
6. Everything runs as one resumable job per change; jobs of one project never overlap
   (default lock key `project:<id>`).

## 4. The `plugins-change` job

Params: `{ projectId, add: [name], update: [name] | 'all', remove: [name] }`. Steps (keys are
stable):

| Step | What it does |
| --- | --- |
| `sources` | use the shared `org-plugins` clone as it is (cloned if missing, see `docs/repositories.md`), compute and validate the plan |
| `composer_deps` | `composer require` the Composer packages the plan needs (skipped if none) |
| `apply` | per action: `plugin:install`, `plugin:update` or `plugin:remove`; progress is kept in job state so a resume skips finished plugins |
| `compile` | `plugin:config:compile` |
| `migrate` | `php webrium migrate` (skipped for removal only) |
| `npm_deps` | npm packages the plugins declare (see below); skipped when none are declared or all are installed |
| `build` | `npm run build` (skipped if the project has no build script) |
| `setup_notes` | record setup guides of newly installed plugins as pending notes |
| `verify` | when the dev server is running, `GET /` must not return a 5xx |

A second job type, `refresh-sources` (`docs/repositories.md`), updates the shared clones; the plugin page's
"Check for updates" runs it for `org-plugins` only.

**npm packages of a plugin.** A plugin whose frontend imports a package declares it in its definition
(`org-plugins/definitions/<name>.json`) as `"npm": {"package": "version range"}` (ranges or tags only; no URL, git or
file specifiers). The Console (`webrium/console` >= 2.4.0) adds the missing ones to the project `package.json` on
install and update, remembers which it added and removes them again when the last plugin that declares them is
removed. It never runs npm. Studio's `npm_deps` step runs `npm install` when declared packages are missing from
`node_modules` (and installs them itself with `--save` when the project still has an older Console). Example:
`insight` 1.2.5 declares `rrweb`, `rrweb-player`, `simpleheat`. If `build` still fails on a missing package, the
definition lacks it: add it to the `npm` field in `org-plugins` (bump the version and export as the org-plugins
README describes), then resume the job.

## 5. Setup notes

Table `plugin_setup(project_id, plugin, version, guide, status, created_at, done_at)`
(migration 4). After a plugin is **newly installed**, Studio finds its guide (registry
`setup_guide`, else `{NAME}_SETUP.md` at the root, else `system-docs/other-plugins-docs/{name}/`)
and stores a `pending` note. Studio already ran migrate, compile and build, so the notes cover what
is left. The UI shows each note with the guide path, a "Copy prompt for Claude Code" button and
"Mark done". Studio does not guess or run any of those steps.

## 6. Code layout

- `server/projects/plugin-plan.js`: pure planning (version constraints, dependency order,
  removal checks). No I/O, easy to test.
- `server/projects/plugins.js`: reads the installed registry and the available packages; setup
  notes store.
- `server/jobs/types/plugins-change.js`, `refresh-sources.js`: the jobs.
- Project type builder gets `.protect(names | fn)`.
- API: `GET /api/projects/:id/plugins`, `POST .../plugins/plan`, `POST .../plugins` (creates the
  job), `POST .../plugins/refresh`, `POST .../plugins/setup/:name/done`.
- CLI: `studio plugin list|available|plan|install|update|remove|setup <project> ...`.
- UI: `/projects/:id/plugins` page, linked from the project page; destructive actions use
  `confirmDialog` (`web/src/dialogs.js`).

## 7. Not in this phase

Plugin version pinning/downgrade, installing a plugin from a local zip or URL, editing plugin
settings, running a plugin's seeders (left to the setup notes), restoring from the backups the
plugin CLI creates.
