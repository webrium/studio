/*
 * Pure planning for plugin changes (docs/plugins.md). No I/O: the caller passes what is
 * installed and what is available, and gets back an ordered list of actions or errors.
 */

const numbers = (v) => String(v).split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : 0));

export function compareVersions(a, b) {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** One comparator like ">=1.2", "^1.4.0", "~2.1", "1.2.*", "3.0". Unknown formats (e.g. "dev-main") pass. */
function testComparator(version, cmp) {
  const m = /^(>=|<=|>|<|=|\^|~)?\s*v?(\d+(?:\.\d+)*)(\.\*)?(?:-[\w.]+)?$/.exec(cmp);
  if (!m) return true;
  const [, op = '=', base, wildcard] = m;
  const parts = base.split('.').map(Number);
  const cmpV = compareVersions(version, base);
  const upper = (...p) => compareVersions(version, p.join('.')) < 0;
  if (wildcard) return cmpV >= 0 && upper(...parts.slice(0, parts.length - 1), parts[parts.length - 1] + 1);
  switch (op) {
    case '>=': return cmpV >= 0;
    case '>': return cmpV > 0;
    case '<=': return cmpV <= 0;
    case '<': return cmpV < 0;
    case '=': return parts.length >= 3 ? cmpV === 0 : cmpV >= 0 && upper(...parts.slice(0, -1), parts[parts.length - 1] + 1);
    case '~':
      return cmpV >= 0 && (parts.length === 1 ? upper(parts[0] + 1) : upper(parts[0], parts[1] + 1));
    case '^': {
      if (parts[0] > 0 || parts.length === 1) return cmpV >= 0 && upper(parts[0] + 1);
      if ((parts[1] ?? 0) > 0 || parts.length === 2) return cmpV >= 0 && upper(0, (parts[1] ?? 0) + 1);
      return cmpV >= 0 && upper(0, 0, (parts[2] ?? 0) + 1);
    }
    default: return true;
  }
}

/** Composer style: "||" separates alternatives, spaces or commas mean AND. */
export function satisfies(version, constraint) {
  const c = String(constraint ?? '*').trim();
  if (!c || c === '*') return true;
  return c.split('||').some((alt) => alt.trim().split(/[\s,]+/).filter(Boolean).every((cmp) => testComparator(version, cmp)));
}

const isPluginKey = (key) => !key.includes('/') && key !== 'webrium';

/** name -> [names of installed plugins that require it] */
export function requiredByMap(installedNames, available) {
  const map = new Map();
  for (const name of installedNames) {
    for (const key of Object.keys(available.get(name)?.requires ?? {})) {
      if (!isPluginKey(key)) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(name);
    }
  }
  return map;
}

/**
 * @param {object} args
 * @param {Map<string,{name,version,zip,requires}>} args.available  newest package per plugin
 * @param {Map<string,{version}>} args.installed
 * @param {string[]} [args.add]
 * @param {string[]|'all'} [args.update]
 * @param {string[]} [args.remove]
 * @param {Set<string>} [args.protectedNames]  plugins the project type forbids removing
 * @returns {{ actions: object[], composer: object, warnings: string[], errors: string[] }}
 */
export function planChange({ available, installed, add = [], update = [], remove = [], protectedNames = new Set() }) {
  const errors = [];
  const warnings = [];
  const actions = [];

  if (!add.length && !remove.length && !(update === 'all' || update.length)) {
    return { actions, composer: {}, warnings, errors: ['Nothing to do: name plugins to add, update or remove.'] };
  }

  if (remove.length) {
    if (add.length || update === 'all' || update.length) errors.push('Removing plugins is a separate change; do not combine it with install or update.');
    const removing = new Set(remove);
    const dependents = requiredByMap(
      [...installed.keys()].filter((n) => !removing.has(n)),
      available,
    );
    for (const name of remove) {
      if (!installed.has(name)) errors.push(`"${name}" is not installed.`);
      else if (protectedNames.has(name)) errors.push(`"${name}" is required by this project type and cannot be removed.`);
      else if (dependents.get(name)?.length) errors.push(`"${name}" is required by ${dependents.get(name).join(', ')}; remove those first.`);
      else actions.push({ op: 'remove', name, from: installed.get(name).version, reason: 'requested' });
    }
    return { actions: errors.length ? [] : actions, composer: {}, warnings, errors };
  }

  const planned = new Map();
  const visiting = new Set();
  const composer = {};

  const visit = (name, reason, constraint = '*', from = null) => {
    const who = from ? ` (required by ${from})` : '';
    if (planned.has(name)) {
      if (!satisfies(planned.get(name).version, constraint)) errors.push(`"${name}" ${planned.get(name).version} does not satisfy ${constraint}${who}.`);
      return;
    }
    if (visiting.has(name)) {
      errors.push(`Circular plugin dependency at "${name}".`);
      return;
    }
    const have = installed.get(name);
    const pkg = available.get(name);
    if (have && satisfies(have.version, constraint) && reason !== 'requested-update') return;
    if (!pkg) {
      errors.push(`"${name}" is not available in org-plugins${who}.`);
      return;
    }
    if (!satisfies(pkg.version, constraint)) {
      errors.push(`"${name}" ${pkg.version} (newest available) does not satisfy ${constraint}${who}.`);
      return;
    }
    if (have && compareVersions(pkg.version, have.version) <= 0) return; // nothing newer to apply
    visiting.add(name);
    for (const [key, c] of Object.entries(pkg.requires ?? {})) {
      if (isPluginKey(key)) visit(key, have ? 'dependency-update' : 'dependency', c, name);
      else if (key.includes('/')) {
        if (!(key in composer)) composer[key] = c;
        else if (composer[key] !== c) warnings.push(`Composer package ${key} is required as ${composer[key]} and ${c}; using ${composer[key]}.`);
      }
    }
    visiting.delete(name);
    const entry = have
      ? { op: 'update', name, from: have.version, version: pkg.version, zip: pkg.zip, reason: reason === 'requested-update' ? 'requested' : `required${from ? ` by ${from}` : ''}` }
      : { op: 'install', name, version: pkg.version, zip: pkg.zip, reason: reason === 'requested' ? 'requested' : `required${from ? ` by ${from}` : ''}` };
    planned.set(name, entry);
    actions.push(entry);
  };

  for (const name of add) {
    if (installed.has(name)) errors.push(`"${name}" is already installed (use update).`);
    else if (!available.has(name)) errors.push(`"${name}" is not available in org-plugins.`);
    else visit(name, 'requested');
  }

  const toUpdate = update === 'all'
    ? [...installed.keys()].filter((n) => available.has(n) && compareVersions(available.get(n).version, installed.get(n).version) > 0)
    : update;
  if (update === 'all' && !toUpdate.length && !add.length) errors.push('Everything is up to date.');
  for (const name of toUpdate) {
    if (!installed.has(name)) errors.push(`"${name}" is not installed.`);
    else if (!available.has(name)) errors.push(`"${name}" is not available in org-plugins.`);
    else if (compareVersions(available.get(name).version, installed.get(name).version) <= 0) errors.push(`"${name}" is already up to date (${installed.get(name).version}).`);
    else visit(name, 'requested-update');
  }

  return { actions: errors.length ? [] : actions, composer, warnings, errors };
}
