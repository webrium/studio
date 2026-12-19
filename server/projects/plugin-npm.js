import fs from 'node:fs';

/*
 * npm packages a plugin declares in its definition ("npm": {"package": "range"}, org-plugins).
 * webrium/console (>= 2.4.0) writes them into package.json on install/update; this module only tells Studio what to
 * install before the build, and covers a console that is older and ignores the field.
 */

const NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
// A version range or dist-tag only: no URL, git, file or path (":" and "/" are not allowed), because the value reaches `npm install`.
const RANGE = /^[A-Za-z0-9^~<>=*.+| _-]{1,100}$/;

/** name -> range of the packages declared by the plugins this change installs or updates. Invalid entries are ignored. */
export function npmPackagesOf(available, actions) {
  const out = {};
  for (const a of actions) {
    if (a.op === 'remove') continue;
    for (const [name, range] of Object.entries(available.get(a.name)?.npm ?? {})) {
      if (NAME.test(name) && name.length <= 214 && typeof range === 'string' && RANGE.test(range) && !(name in out)) out[name] = range.trim();
    }
  }
  return out;
}

/** absent: not listed in package.json at all; uninstalled: listed but not in node_modules. */
export function npmMissing(dir, wanted) {
  const pkgPath = `${dir}/package.json`;
  const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : null;
  const absent = [];
  const uninstalled = [];
  for (const name of Object.keys(wanted)) {
    const listed = pkg && ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].some((k) => pkg[k]?.[name]);
    if (!listed) absent.push(name);
    else if (!fs.existsSync(`${dir}/node_modules/${name}/package.json`)) uninstalled.push(name);
  }
  return { absent, uninstalled };
}
