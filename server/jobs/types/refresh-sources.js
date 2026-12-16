import { getSettings } from '../../settings.js';
import { listRepos } from '../../projects/repos.js';
import { syncRepo } from '../../projects/sources.js';

/**
 * Brings Studio's cached repositories up to date (docs/repositories.md): fetch + reset to the remote head.
 * Params: { repos?: [name] } (default: every repository). One step per repository; a failing one does not stop the others.
 */
export default {
  type: 'refresh-sources',
  title: 'Update repositories',
  description: 'Update the shared repository clones (org-plugins, docs) from their remotes',
  params: [{ name: 'repos', description: 'repository names; default all' }],
  lockKey: () => 'type:refresh-sources',
  validate(p) {
    const known = listRepos(getSettings()).map((r) => r.name);
    const bad = (p.repos ?? []).filter((n) => !known.includes(n));
    if (bad.length) throw new Error(`Unknown repository: ${bad.join(', ')}. Known: ${known.join(', ')}`);
  },
  steps(p) {
    const wanted = p.repos?.length ? p.repos : listRepos(getSettings()).map((r) => r.name);
    return wanted.map((name) => ({
      key: `sync_${name}`,
      title: `Update ${name}`,
      continueOnError: wanted.length > 1,
      async run(ctx) {
        const repo = listRepos(ctx.settings).find((r) => r.name === name);
        if (!repo) throw new Error(`Repository ${name} is no longer known (is its module loaded?).`);
        const before = repo.info?.commit;
        await syncRepo(ctx, name, repo.url);
        const after = listRepos(ctx.settings).find((r) => r.name === name).info;
        ctx.log(before && before === after?.commit ? `${name}: already up to date (${after.commit.slice(0, 8)})` : `${name}: now at ${after?.commit.slice(0, 8)} "${after?.subject}"`);
      },
    }));
  },
};
