/*
 * Registries filled by the core and by modules while they load (see docs/modules.md).
 * Nothing here talks to the database or the network.
 */

export const STUDIO_API = 1;

export const registry = {
  /** { name, version, title, description, dir, status: 'loaded' | 'error', error? } */
  modules: [],
  /** project type id -> { id, title, description, module, meta, plugins[], repos[], steps[], env[], checks[], protect[], exports[] } */
  types: new Map(),
  /** { module, plugin } Fastify plugins mounted at /api/modules/<module> */
  routes: [],
};

export const CORE_TYPE = 'webrium';

function newType(id, { title, description = '', module = null, meta = null }) {
  return { id, title, description, module, meta, plugins: [], repos: [], steps: [], env: [], checks: [], protect: [], exports: [] };
}

export function resetRegistry() {
  registry.modules = [];
  registry.types = new Map();
  registry.routes = [];
  registry.types.set(CORE_TYPE, newType(CORE_TYPE, { title: 'Webrium', description: 'Plain Webrium project with the configured plugins.' }));
}
resetRegistry();

export function getProjectType(id) {
  const type = registry.types.get(id);
  if (!type) throw new Error(`Project type "${id}" is not available (is its module loaded?).`);
  return type;
}

/** The type new projects get when none is chosen: the first module type, else the plain one. */
export function defaultProjectType() {
  return [...registry.types.values()].find((t) => t.module)?.id ?? CORE_TYPE;
}

export function listProjectTypes() {
  return [...registry.types.values()].map(({ id, title, description, module }) => ({ id, title, description, module }));
}

export function addProjectType(id, def, module) {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`Invalid project type id: ${id}`);
  if (registry.types.has(id)) throw new Error(`Project type "${id}" already exists`);
  const type = newType(id, { ...def, module });
  registry.types.set(id, type);
  return type;
}
