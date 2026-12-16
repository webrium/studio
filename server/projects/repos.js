import { registry } from '../modules/registry.js';
import { PLUGIN_SOURCE, repoInfo } from './sources.js';

/** Every repository Studio keeps in its cache: org-plugins plus what project types ask for. */
export function listRepos(settings) {
  const seen = new Map([[PLUGIN_SOURCE.name, { name: PLUGIN_SOURCE.name, setting: PLUGIN_SOURCE.setting, owner: 'core' }]]);
  for (const type of registry.types.values()) {
    for (const repo of type.repos) if (!seen.has(repo.name)) seen.set(repo.name, { ...repo, owner: type.module ?? 'core' });
  }
  return [...seen.values()].map((r) => ({ ...r, url: settings[r.setting] ?? '', info: repoInfo(r.name, settings.git_bin) }));
}
