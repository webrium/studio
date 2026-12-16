# Shared repositories

Short design. Studio keeps **one clone of every repository** it needs (org-plugins, and what
project types ask for, e.g. `nitrocode`: system-docs and Webrium docs) in `data/cache/repos/<name>`.
Projects never clone anything themselves.

## Rules

1. **One clone, in Studio.** A project gets what it needs from that clone: plugin zips are installed
   straight from it (`docs/plugins.md`); documentation repositories are **copied** into the project
   without their `.git` folder (`system-docs/`, `system-docs/webrium-docs/`). The project's own git
   history ignores them (`/system-docs` in `.gitignore`).
2. **Updating is an explicit action.** Creating a project and installing plugins use the cache as it
   is and only clone a repository that is missing; they never fetch. Settings > Repositories shows
   each repository (URL, commit, date, subject) with an "Update repositories" button, and
   `studio repos update` does the same. The plugin page has "Check for updates" for org-plugins only.
3. **Update = fetch + reset to the remote head.** Studio's clones are its own and never carry local
   changes, so this equals a `git pull` that can never conflict.
4. A repository that fails to update (no access, network) is reported, the others still update, and
   the cache is left as it was.
5. Existing projects are not touched by an update. Their copy of the docs is as of creation time
   (a per-project "refresh docs" action is not part of this change).

## Code

- `server/projects/sources.js`: `ensureRepo` (clone if missing), `syncRepo` (update), `copyFromCache`
  (copy without `.git`), `repoInfo` (commit, date, subject).
- `server/projects/repos.js`: the list of repositories: org-plugins plus every project type's `repos`.
- Job `refresh-sources` (params `{ repos?: [name] }`, default all): one step per repository.
- API: `GET /api/repos`, `POST /api/repos/refresh`. CLI: `studio repos [update [names...]]`.
- Module API: `studio.lib.copyFromCache(name, dest)` replaces `cloneFromCache`.
