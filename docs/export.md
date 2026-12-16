# Export (phase 3)

Short technical design. Export turns a project into one deployable zip. The mechanism is part
of the **generic core**; what a given kind of site adds or leaves out comes from the project type
(see `docs/modules.md`).

## 1. What the user gets

`Export zip` on the project page (or `studio export create <project>`) runs the `export-project`
job and ends with a file under Studio's data folder: `data/exports/<slug>/<slug>-<timestamp>.zip`.
The page lists earlier exports with Download and Delete. The zip is for putting the site on a
server: **dev-only and secret material is left out, `vendor/` is in, the frontend is built.**

## 2. What is in and out

In: the whole project including `vendor/` and the freshly built `public/build/`.

Out (core, any project):

- `.git`, `node_modules` (any depth), `.idea`, `.vscode`, `.claude`, `.DS_Store`, `*.log`
- Secrets: `.env` and every `.env.*` except `*.example*`, and `*.key` / `*.pem` in the project's own
  folders (vendor keeps its CA bundles)
- `system-docs`, `storage/app/org-plugins`, `org-plugins` (developer repositories; the shared
  plugin source lives in Studio, see `docs/plugins.md`)
- Runtime data: contents of `storage/logs`, `storage/framework/{cache,sessions,firewall,schedule-locks}`,
  `storage/app/plugins/backups`. These folders are kept (empty, with a `.gitkeep`) because the
  framework expects them.

Out (a project type adds more): `nitrocode` leaves out `CLAUDE.md`, `README.md` (developer notes)
and the plugin `*_SETUP.md` guides.

Added by Studio, never taken from the project:

- `.env.production.example`: the project's `.env` with secrets and database credentials blanked,
  `APP_DEBUG=false` (numeric and boolean settings such as `*_TTL_SECONDS` are not secrets and stay), plus type overrides (`nitrocode`: `FIREWALL_MODE=production`, placeholder
  site URLs). Only key names of blanked values are listed, never values.
- `STUDIO_EXPORT.md`: what this zip is, the deployment steps (document root is `public/`, copy
  the env template to `.env` and fill it, `php webrium migrate`, `plugin:config:compile`, cron
  `schedule:run`, writable `storage/`), plus type notes (`nitrocode`: the seeded development admin
  `admin / admin123` must be changed or removed, set `SITEMAP_BASE_URL`).

The database is **not** in the zip (no dump in this phase).

## 3. The `export-project` job

Params: `{ projectId }`. Steps (stable keys):

| Step | What it does |
| --- | --- |
| `prepare` | project is ready; export folder exists |
| `build` | `npm run build` in the project (skipped without a build script); type checks, e.g. `nitrocode` needs the three keys in `public/build/.vite/manifest.json` |
| `stage` | copy the allowed files into `data/exports/.stage/<job>` (the project itself is never modified) |
| `files` | write `.env.production.example` and `STUDIO_EXPORT.md` into the stage; warn if `composer.json` has `require-dev` (vendor is copied as installed) |
| `verify` | stage has `vendor/autoload.php`, `public/index.php`, no `.env`, no `node_modules`; no long secret value from the development `.env` appears in any file (fails with the path and the key
name, never the value; values already present in the project's own `*.example*` files and short values
such as a common default password are not scanned, they match too much, so for those the exclusions are the protection); `php -l public/index.php` |
| `zip` | write the zip (keeps file modes, so `webrium` stays executable), record it in the `exports` table |
| `cleanup` | remove the stage |

Everything is resumable; `stage` empties its own stage folder first. A failed export keeps its stage
for the resume; `prepare` removes stages older than 3 days.

## 4. Rules

1. Never modify the project; only the build output (`public/build`) changes, as in any build.
2. Never print, log or zip secrets. The leak check is a safety net on top of the exclusions.
3. Exports are never deleted automatically; Delete in the UI asks first (`confirmDialog`).
4. Symlinks are skipped with a warning (none are expected).

## 5. Code layout

- `server/projects/export-rules.js`: pure: exclusion matching, env template, notes. Unit-testable.
- `server/projects/exports.js`: `exports` table (migration 5), paths, list/delete.
- `server/jobs/types/export-project.js`: the job. Zip writing uses `yazl`.
- Project type builder gets `.export({ exclude, env, notes, check })` (all optional).
- API: `POST /api/projects/:id/export`, `GET /api/projects/:id/exports`,
  `GET .../exports/:eid/download`, `DELETE .../exports/:eid`.
- CLI: `studio export create|list <project>`.
- UI: Export card on the project page (`confirmDialog` before starting).

## 6. Not in this phase

Database dump, runtime-only source pruning (`resources/js` etc., allowed by `CMS_SETUP.md`),
`composer install --no-dev` in the stage, signed or encrypted zips, uploading to a server.
