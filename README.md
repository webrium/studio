# WebriumStudio

A local tool that creates and develops Webrium PHP sites as automatically as possible:
it installs the framework, the plugins and the database, runs the dev server and (later)
exports the finished project as a zip. The core works for any Webrium project; everything
specific to NitroCode sites (the `cms` plugin, the site's `client{name}` plugin, brand colours,
the Nitro Design page builder) lives in the `nitrocode` module. See `docs/modules.md`.

> **For the assistant (Claude Code):** read this whole file before changing
> anything. Studio is built to be driven by an agent too: prefer the CLI
> (`npm run studio -- ...`) to inspect and run jobs.

## Source repositories

- **Core (public):** `git@github.com:webrium/studio.git`: this repository (projects, plugins, jobs, export, the module loader).
- **NitroCode module (private, commercial):** `git@github.com:webrium/studio-modules-nitrocode.git`, cloned into `modules/nitrocode/` (that folder is in `.gitignore` of the core and has its own `.git`). It holds Nitro Design, the theme, the design library and their docs (`modules/nitrocode/docs/`).
  Setup: `git clone git@github.com:webrium/studio-modules-nitrocode.git modules/nitrocode`. Without it the core still runs (plain Webrium project type, no NitroCode UI).
- `org-plugins` has its own private repository; Studio clones it into `data/cache/repos/` (ignored). Never commit it, `data/` or `.env` to either repository. Commit module changes inside `modules/nitrocode/`, core changes in the root.

## Status and roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Studio foundation: settings, job runner with live logs and resume, CLI, system check | **done** |
| 1 | Projects: brand (short/full name, 512 px icon), project list and page, create pipeline (20 resumable steps, see below), dev server start/stop | **done** |
| M | Modules: generic core + `nitrocode` module (project types, pipeline steps, settings, UI panels), see `docs/modules.md` | **done** |
| 2 | Plugin management: install, update, remove from `org-plugins` with dependency resolution, compile, migrate, rebuild; `*_SETUP.md` steps handed to Claude Code, see `docs/plugins.md` | **done** |
| 3 | Export: build, then zip the project **including `vendor/`**, without `node_modules`, `system-docs`, `org-plugins` and secrets, see `docs/export.md` | **done** |
| 4 | Brand colours and theme: palette, semantic colour tokens, generated `tokens.css` + daisyUI theme in the client plugin, see `modules/nitrocode/docs/theme.md` | **done** |
| 5–6 | *Removed.* A page workshop on top of `pagebuilder2` and a Studio template library of its sections were built first and then dropped (pagebuilder2 has a closed set of item types and classes): replaced by Nitro Design, phase 7 | **removed** |
| 7 | **Nitro Design**: Studio's own design engine, independent of `pagebuilder2`. Sections are real code (PHP view + free Tailwind classes) copied into the site theme; the home page is a Cms dynamic data-builder page, so its text stays editable in the admin panel and through NitroApi. First slice: 1 hero, 1 features section, 1 home template, apply job, preview, content editing; see `modules/nitrocode/docs/nitro-design.md` | **in progress: engine, site templates, motion, forms and theme views done; building the ready-made template library (`angle` done, next designs wait for the user's references); hand-over in `docs/development-status.md`** |

Decisions already taken:

- Studio has **no built-in AI**. Claude Code helps from outside (CLI, README,
  per-project task notes).
- The NitroApi key is created **without changing `cms` or the site's code**:
  either an admin creates it and gives it to Studio, or a side script registers a
  token in the site's database.
- Sites are single-language, `fa` by default. A site template lists the languages
  its sample content has (`locales`) and the apply dialog chooses one (it can also
  set `LOCALE`); real multilingual setup is left to the site admin or Claude Code.
- Studio only runs sites in development mode; it edits template, theme, colours
  and plugins, and exports a zip.

- The NitroApi key is not part of phase 1: Nitro Design (phase 7) issues it with "Connect".
- The generated site has the `client{name}` plugin skeleton only. The theme stays inactive (`SITE_THEME` is `CmsDefault`) until the owner applies "Brand & theme" (phase 4).

## Stack

- Node.js >= 22.13 (uses the built-in `node:sqlite`), ESM, plain JavaScript.
- Server: Fastify 5 (`server/`). Data: SQLite at `data/studio.sqlite` (git-ignored).
- Web UI: Vue 3 + Vue Router, Vite, Tailwind CSS 4, daisyUI 5 (`web/`).
  The interface is English, left-to-right, with a dark console-style theme (custom daisyUI theme `studio` in `web/src/style.css`; system fonts only).

## Commands

```bash
npm install
npm run dev          # API on 127.0.0.1:4600 (auto-restart) + Vite UI on http://127.0.0.1:5180
npm run build        # builds the UI into dist/web
npm start            # API + built UI on http://127.0.0.1:4600

npm run studio -- check                       # system check (PHP, Composer, Node, Git, MySQL, repos)
npm run studio -- settings                    # list settings (secrets masked)
npm run studio -- settings set <key> <value>
printf '%s' "$PASS" | npm run studio -- settings set db_password --stdin
npm run studio -- project list | show <id> | start <id> | stop <id> | remove <id>
npm run studio -- project types               # project types and the module that owns each
npm run studio -- project create --short ShahAsal --full "Shah Asal" [--type nitrocode] [--icon icon.png]
npm run studio -- modules                     # loaded modules and load errors
npm run studio -- plugin list <project>       # installed plugins, updates, who requires whom
npm run studio -- plugin available <project>  # plugins from org-plugins not yet installed
npm run studio -- plugin plan <project> add|update|remove <names...>   # preview, changes nothing
npm run studio -- plugin install|update|remove <project> <names...>    # update with no names = all
npm run studio -- plugin setup <project> [done <name>]                 # setup guides still to do
npm run studio -- repos [update [names...]]                            # shared clones of org-plugins and docs; update = fetch + reset
npm run studio -- export create|list <project>                         # deployable zip in data/exports/<slug>/
npm run studio -- job types | list | show <id> | logs <id> -f | resume <id> | cancel <id>
npm run studio -- job run <type> --param key=value
```

Add `--json` to any CLI command for machine-readable output. A failed job exits
with code 1.

Environment overrides: `STUDIO_PORT`, `STUDIO_HOST`, `STUDIO_DATA_DIR`,
`STUDIO_MAX_JOBS`, `STUDIO_LOG_LEVEL`, `STUDIO_MODULES_DIR` (colon separated, default `modules/`).

## Projects (phase 1)

A project is a row in the `projects` table (with a `kind`, its project type, and a JSON `meta`
filled by the type) plus a site folder under the projects folder (Settings > General). Folder and
database are `{slug}` from the short name. The 512x512 PNG icon is optional, is sent as base64 in
the JSON body (no upload library) and is checked byte by byte.

`create-project` is a job (`server/jobs/types/create-project.js`). Core steps: `prepare` (MySQL
reachable, database name free, folder empty) -> `sources` (refresh the repository cache, plan
plugins) -> `skeleton` (`composer create-project`) -> `git_init` -> `composer_deps` ->
`plugins_install` -> `env` -> `npm_install` -> `init` -> `database` -> `migrate` -> `seed` (skipped
without seeders) -> `build` -> `serve` (dev server + HTTP checks) -> `finalize`.

The project type adds to that list. `nitrocode` (module) adds `bootstrap` (after `plugins_install`:
edits `public/index.php`, writes `.webrium.conf.json` and `.gitignore`, following the cms
`CMS_SETUP.md`), `frontend_config` (after `env`), `dev_repos`, `client_plugin`, `readme` (after
`seed`) and `verify_build` (after `build`), installs `cms` plus its settings-defined plugins, and
checks `/about`, `/login`, `/register`, `/admin-auth/login` and a 404 route. The plain `webrium`
type installs only the plugins listed in Settings > Plugins.

Facts the pipeline relies on (all verified):

- Plugin zips, `require` lists and Composer packages come from `org-plugins` (`definitions/*.json`,
  `dist/*.zip`); plugin dependencies are installed first, `cms` always. `require` keys with a "/"
  are Composer packages.
- Repositories are cloned once into `data/cache/repos/` and refreshed per creation; sites are
  cloned from that cache and get the real URL as `origin`.
- Studio never reuses or drops a database, and refuses a non-empty project folder.
- The skeleton's `public/index.php` has three known strings that `bootstrap` replaces; if the
  skeleton changes, the step fails with a clear message instead of guessing.
- npm: never use `--prefer-offline` (a damaged cache silently skipped Rollup's native package).
  `npm_install` checks that Rollup loads, and reinstalls from a clean state once if not.
- On a fresh site `/admin-auth/login` redirects to `/login`; the dev admin is `admin` / `admin123`.
- Dev server: `php -S 127.0.0.1:{port} -t public` (4 workers), started detached; its pid is in
  the database and checked against `/proc` before Studio trusts it. Logs: `data/logs/`.
- "Remove from Studio" only deletes the Studio record; the folder and database stay.

API: `GET/POST /api/projects` (body takes `type`), `GET/DELETE /api/projects/:id`,
`GET /api/projects/:id/icon`, `POST /api/projects/:id/start|stop`, `GET /api/project-types`,
`GET /api/modules`; module routes live under `/api/modules/<name>/...`. CLI: `studio project list|show|create|start|stop|remove`.

## Plugins (phase 2)

Full design: `docs/plugins.md`. Per project: list installed plugins (read from the site's
`storage/app/plugins/plugins.json`), install (with missing dependencies and their Composer
packages), update one or all, remove one. One `plugins-change` job does it: plan, Composer,
apply (`plugin:install|update|remove`), `plugin:config:compile`, `migrate`, `npm run build`,
setup notes, a `GET /` check. Facts and rules:

- Planning is pure (`server/projects/plugin-plan.js`) and previewed before anything runs
  (`plugin plan`, `POST /api/projects/:id/plugins/plan`).
- Removal is refused when another installed plugin requires it or the project type protects it
  (`nitrocode` protects `cms`). Database tables and Composer packages are never removed.
- `plugin:remove` asks for confirmation and aborts with exit code 0 under `--no-interaction`;
  Studio answers `y` on stdin and checks the registry after every action. Install uses `--force`
  (the CLI backs up what it overwrites) because removal leaves a few root files behind.
- Plugin definitions do not declare npm packages: a plugin whose frontend needs one fails at
  `build` with a message naming it. Install it, then resume the job.
- Newly installed plugins with a `*_SETUP.md` get a pending note on the plugin page, with a
  "Copy prompt for Claude Code" button and "Mark done".
- API: `GET /api/projects/:id/plugins`, `POST .../plugins/plan`, `POST .../plugins`,
  `POST .../plugins/refresh`, `POST .../plugins/setup/:name/done`.

## Export (phase 3)

Full design: `docs/export.md`. `export-project` builds the frontend, copies the allowed files to a
stage folder, writes `.env.production.example` (secrets and database credentials blanked,
`APP_DEBUG=false`) and `STUDIO_EXPORT.md` (deployment steps), checks the stage, and zips it to
`data/exports/<slug>/<slug>-<timestamp>.zip` with `vendor/` included. Left out: `.git`,
`node_modules`, `.env*` (except examples), key files, `system-docs`, `org-plugins`, logs, caches,
plugin backups; `nitrocode` also leaves out `CLAUDE.md`, `README.md` and `*_SETUP.md`. The
database is not included. The project is never modified except by its own build. API:
`POST /api/projects/:id/export`, `GET .../exports`, `GET .../exports/:eid/download`,
`DELETE .../exports/:eid`. A project type adds rules with `.export({ exclude, env, notes, check })`.

## Brand and theme (phase 4)

Full design: `modules/nitrocode/docs/theme.md`. The `nitrocode` module turns up to three brand colours (primary, optional
secondary/accent, "auto" derives them) and a corner style (sharp/soft/round) into 11-step OKLCH
scales, the daisyUI semantic tokens with readable `-content` colours, and a WCAG contrast report
(low contrast only warns). UI: project page > "Brand & theme" (1. theme type: clean, bold, soft or custom; 2. style properties: corners, English font, Arabic & Persian font, heading weight and size, section spacing, shadows, borders, buttons; 3. colours; live page preview, scales, tokens,
contrast table; sections use the generated style tokens, see `modules/nitrocode/docs/theme.md` section 8). "Apply" runs the `nitrocode-theme` job: `generate`, `write` (`tokens.css` is always
rewritten; `site.css`, `site.js` and `Layout.php` of the `client{name}` theme are created once and then
belong to the site), `wire` (adds the Vite input, sets `SITE_THEME` and `MAIN_LAYOUT` in `.env`),
`build`, `verify` (built CSS holds the colour; if the dev server runs, public pages answer 200 with
the theme). Only the public site changes; admin and client panels keep their own look. API:
`GET /api/modules/nitrocode/projects/:id/theme`, `POST .../theme/preview`, `POST .../theme`.
CLI: `studio job run nitrocode-theme --param projectId=<id> --param primary='#2563eb' [--param secondary=… accent=… preset=clean|bold|soft|custom]` (custom also takes `radius font fontAr headingWeight scale density shadow border button`).

## Shared repositories

Full design: `docs/repositories.md`. Studio keeps **one clone** of every repository it needs in
`data/cache/repos/` (org-plugins, and for `nitrocode` system-docs and Webrium docs). Projects never
clone: plugins are installed straight from the clone, and docs are **copied** into the site without
`.git` (`system-docs/`, `system-docs/webrium-docs/`). Creating a project or installing a plugin uses
the clones as they are (it only clones a missing one, no fetch). Updating is explicit: Settings >
Shared repositories > "Update repositories", or `studio repos update` (fetch + reset to the remote
head, equal to a `git pull` that cannot conflict). One repository failing does not stop the others.
Existing sites keep the docs they were created with. API: `GET /api/repos`, `POST /api/repos/refresh`.

**Framework documentation (template engine, routing, FoxDB…):** https://github.com/webrium/docs. Studio's
local clone is `data/cache/repos/webrium-docs/` (template engine: `template-engine/`, start at
`llms.txt`); read it before writing views, components or section markup.

## Layout

```text
server/
  index.js            starts the API and the job queue
  app.js              HTTP routes (/api/...)
  config.js           paths, ports, limits
  db.js               SQLite connection and ordered migrations (append only)
  settings.js         settings schema, defaults, validation
  lib/exec.js         run a command, stream its lines, kill its process group
  jobs/runner.js      job model: create, claim, execute, resume, cancel, queue
  jobs/types/         job types; index.js is a registry modules can add to (system-check, create-project)
  projects/           names, png check, .env editing, repo cache + plugin planning,
                      project store, dev server manager, shared step helpers (helpers.js)
  projects/plugin-plan.js, plugins.js   plugin planning (pure) and installed/available/setup notes
  projects/export-rules.js, exports.js  export rules (pure) and the exports table/paths
  projects/repos.js, sources.js         list of shared repositories; clone/copy/info helpers
  modules/            registry, loader, module API (api.js) and pipeline assembly (pipeline.js)
modules/<name>/       a module: module.json, server/index.js, optional web/index.js
  nitrocode/          cms-specific parts: settings, project type, steps, site README, UI panels,
                      palette.js (pure colour maths), theme-files.js, theme-job.js, theme-routes.js,
                      nitroapi.js (NitroApi client), site-script.js, site-error.js,
                      nitro/ (Nitro Design: library, apply core, jobs, chrome, routes),
                      design/ (sections, templates, sites, chrome, assets), php/ (side scripts: issue-api-key, set-home-page, delete-page, chrome-settings)
cli/studio.js         CLI on the same database (works without the server)
web/src/              Vue UI: pages/, components/, i18n.js (UI text), api.js, modules.js (module UI slots)
data/                 studio.sqlite (git-ignored)
```

## Jobs

Every long operation (installing, building, exporting) is a **job**: an ordered
list of steps defined in `server/jobs/types/<type>.js`. Jobs, steps and every log
line are stored in SQLite, so the UI, the CLI and Claude Code see the same state.

- A failed or cancelled job can be **resumed**: finished steps are not run again.
  Step keys must therefore stay stable. Steps must be safe to re-run (check
  before creating, never overwrite blindly).
- Jobs with the same lock key (default: one per project) never run at once, even
  across processes.
- If the process running a job dies, the job is marked failed ("interrupted")
  and can be resumed.
- Step context: `ctx.exec(cmd, args, { cwd, env, timeout, allowFail, quiet, display })`,
  `ctx.log`, `ctx.warn`, `ctx.skip(reason)`, `ctx.setState(key, value)` /
  `ctx.state` (persisted between steps and resumes), `ctx.settings`,
  `ctx.signal`. Pass secrets through `env`, never as command arguments, so they
  stay out of logs and `ps`.

API: `GET/PUT /api/settings`, `GET /api/job-types`, `GET/POST /api/jobs`,
`GET /api/jobs/:id`, `GET /api/jobs/:id/logs?after=`, `GET /api/jobs/:id/stream`
(Server-Sent Events: `log`, `job`, `end`), `POST /api/jobs/:id/resume|cancel`.

## Rules for the assistant

1. Generated sites follow the NitroCode rules: never modify `cms` or other plugin
   files of a site; site-specific work goes only into its `client{name}` plugin.
   The reference procedure is `system-docs/core-docs/plugin-installation/CMS_SETUP.md`
   and `system-docs/core-docs/client-site-implementation.md` (in any NitroCode
   project with `system-docs`).
2. Never print, log or commit secrets (database password, NitroApi keys).
   The database password lives only in the Studio database.
3. If a database connection or repository access fails, report it and ask; do not
   guess credentials or work around it.
4. Never drop a database or delete a project folder unless the user asks.
5. Keep replies short; reply in the user's language.
6. UI dialogs: never use `window.alert`, `confirm` or `prompt`. Use the helpers in
   `web/src/dialogs.js` (`confirmDialog`, `messageDialog`, `toast`, built on SweetAlert2,
   themed to the console look). Any destructive or irreversible action (remove, cancel, overwrite)
   must ask through `confirmDialog` with `danger: true`. If a well-known library fits a UI need
   better than hand-written code (dialogs, toasts, drag and drop, date pickers, charts), use it
   and install it in this project with `npm install`; do not hand-roll it.

## Nitro Design (phase 7)

Full design: `modules/nitrocode/docs/nitro-design.md`. Project page > "Nitro Design" (`/m/nitrocode/projects/:id/design`): a list of pages, "Create page" with a template gallery (or a blank page), and a three-pane editor (sections outline with drag and drop, live site preview, field editor with autosave). It needs the
NitroApi plugin, the applied brand theme, a running dev server and a connected key (all shown in a checklist).
"Apply" on a home template runs the job `nitro-design-apply` (`studio job run nitro-design-apply --param projectId=<id>
--param page=home --param template=starter`): it writes the section partials into `app/Views/Themes/Client{T}/Components/Nitro/` (once; never
overwritten afterwards), regenerates the page view, runs `npm run build` when new section code was added, creates or updates
the dynamic page through NitroApi, makes it the home page and verifies the result (200, section count, every class in the CSS).
Sections of the saved page can be moved, added and removed in the Design page ("Apply section changes" = the same job with a `layout` param; content of kept sections stays).
Text is edited in the Design page (or the admin panel, or NitroApi `update-values`) without a rebuild.
Library: `modules/nitrocode/design/{sections,templates,sites,chrome}` (10 plain sections incl. 3 heroes plus 15 `angle-*`, 12 `solid-*` and 13 `ocean-*` sections, page templates incl. the composed `angle-*`, `solid-*` and `ocean-*` pages, forms (`design/forms`), 6 site templates incl. `angle`, `solid` and `ocean`, 6 headers and 6 footers; `atelier` is a first designed site made as a test, not an accepted design: see `modules/nitrocode/docs/templates.md`); `npm run check:library` validates it.
Page templates are *composed* (from sections; the editor can restructure them) or *locked* (one cohesive view; only the content is edited). A **site template** creates all its pages, the header and the footer in one job (`nitro-site-apply`:
`studio job run nitro-site-apply --param projectId=<id> --param site=business --param title="My company"`); the header and footer designs are switched with `nitro-chrome-apply` ("Header & footer" in the UI). Full description: `modules/nitrocode/docs/templates.md`.
