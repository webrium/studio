/*
 * Web parts of modules. Every modules/<name>/web/index.js is compiled into the UI at
 * build time (docs/modules.md, section 6):
 *
 *   export default {
 *     name: 'mymodule',
 *     slots: { 'project.panels': [{ component, types: ['mytype'], order: 10 }] },
 *     routes: [{ path: 'page/:id', component }],      // mounted at /m/<name>/...
 *     nav: [{ to: '/m/mymodule/...', label: 'Title', icon: 'svg path d' }],
 *   };
 */
const entries = import.meta.glob('@modules/*/web/index.js', { eager: true });

export const webModules = Object.values(entries)
  .map((m) => m.default)
  .filter((m) => m && m.name);

export const moduleNav = webModules.flatMap((m) => m.nav ?? []);

/** Components registered for a slot, filtered by project type and sorted by `order`. */
export function slotItems(slot, project) {
  return webModules
    .flatMap((m) => (m.slots?.[slot] ?? []).map((item) => ({ ...item, module: m.name })))
    .filter((item) => !item.types || item.types.includes(project?.kind))
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}
