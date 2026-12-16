/*
 * Pure rules for exporting a project (docs/export.md): what is left out, the production
 * env template and the deployment notes. No I/O here, so it is easy to test.
 */

/** Patterns, relative to the project root. "/x" is anchored at the root, "x" matches any path segment, "*" is a wildcard inside a segment. */
export const CORE_EXCLUDE = [
  '.git', '.github', 'node_modules', '.idea', '.vscode', '.claude', '.DS_Store', '*.log',
  // Key files in the project's own folders (vendor ships harmless ones such as CA bundles).
  '/*.key', '/*.pem', '/storage/app/*.key', '/storage/app/*.pem',
  '/.env', '/.env.*',
  '/system-docs', '/storage/app/org-plugins', '/org-plugins',
  '/storage/app/plugins/backups',
  // Runtime data: the folders are kept (see classify), their files are not.
  '/storage/logs/*', '/storage/framework/cache/*', '/storage/framework/sessions/*',
  '/storage/framework/firewall/*', '/storage/framework/schedule-locks/*',
];

/** Never left out, even when an exclude pattern matches (templates and placeholders). */
export const CORE_KEEP = ['.gitkeep', '*.example', '*.example.*'];

const re = (glob) => new RegExp(`^${glob.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);

function compile(patterns) {
  return patterns.map((raw) => {
    const anchored = raw.startsWith('/');
    const body = anchored ? raw.slice(1) : raw;
    const contentsOnly = anchored && body.endsWith('/*');
    return { anchored, contentsOnly, base: contentsOnly ? body.slice(0, -2) : body, rx: re(contentsOnly ? body.slice(0, -2) : body), raw };
  });
}

function matchesAnchored(rule, parts) {
  // The pattern's segments must match the first segments of the path (so a folder pattern covers everything below it).
  const segs = rule.base.split('/');
  if (parts.length < segs.length) return false;
  return segs.every((s, i) => re(s).test(parts[i]));
}

/**
 * Builds `classify(relPath, isDir)` returning:
 *   'copy'      take the file / folder as it is
 *   'skip'      leave it out
 *   'structure' a folder whose contents are runtime data: create it (with .gitkeep) but copy none of its files
 */
export function makeClassifier({ exclude = [], keep = [] } = {}) {
  const rules = compile([...CORE_EXCLUDE, ...exclude]);
  const keeps = compile([...CORE_KEEP, ...keep]);
  return function classify(rel, isDir) {
    const parts = rel.split('/');
    const name = parts[parts.length - 1];
    if (!isDir && keeps.some((k) => k.rx.test(name))) return 'copy';
    let structure = false;
    for (const rule of rules) {
      if (rule.anchored) {
        if (!matchesAnchored(rule, parts)) continue;
        const depth = rule.base.split('/').length;
        if (rule.contentsOnly) {
          if (parts.length > depth) structure = true; // below the folder: keep the tree, drop the files
          continue;
        }
        return 'skip';
      }
      if (parts.some((p) => rule.rx.test(p))) return 'skip';
    }
    if (structure) return isDir ? 'structure' : 'skip';
    return 'copy';
  };
}

/** Folders that must exist (empty) in the export because their contents are runtime data. */
export function runtimeDirs(exclude = []) {
  return compile([...CORE_EXCLUDE, ...exclude]).filter((r) => r.contentsOnly).map((r) => r.base);
}

// ---------------------------------------------------------------- env template

const SECRET_KEY = /(PASS(WORD)?|SECRET|TOKEN|API_?KEY|PRIVATE|_KEY$|SALT|DSN|CREDENTIAL)/i;
const ALWAYS_BLANK = new Set(['DB_DATABASE', 'DB_USERNAME', 'DB_PASSWORD']);
const LINE = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

export const isSecretKey = (key) => ALWAYS_BLANK.has(key) || SECRET_KEY.test(key);

/**
 * Production template from a development .env: secrets and database credentials blanked,
 * APP_DEBUG=false, then the type's overrides. Returns the text, the names of the blanked keys,
 * and the blanked values worth scanning for (long ones only; a short value like "123456" matches too much).
 */
export function envTemplate(envText, overrides = {}) {
  const blanked = [];
  const secretValues = [];
  const seen = new Set();
  const lines = envText.split(/\r?\n/).map((line) => {
    const m = LINE.exec(line);
    if (!m || line.trimStart().startsWith('#')) return line;
    const [, indent, key, eq, rawValue] = m;
    seen.add(key);
    if (key in overrides) return `${indent}${key}${eq}${overrides[key]}`;
    if (key === 'APP_DEBUG') return `${indent}${key}${eq}false`;
    if (isSecretKey(key)) {
      const value = rawValue.trim().replace(/^["']|["']$/g, '');
      // Names like PASSWORD_RESET_TOKEN_TTL_SECONDS are settings, not secrets: numbers and flags stay (database credentials never do).
      if (!ALWAYS_BLANK.has(key) && /^(\d+|true|false|on|off)$/i.test(value)) return line;
      if (value) {
        blanked.push(key);
        // Names and user names are blanked in the template but are not secrets worth scanning for (the database name is the project name).
        if (value.length >= 8 && key !== 'DB_DATABASE' && key !== 'DB_USERNAME') secretValues.push({ key, value });
      }
      return `${indent}${key}${eq}`;
    }
    return line;
  });
  const extra = Object.entries(overrides).filter(([k]) => !seen.has(k)).map(([k, v]) => `${k} = ${v}`);
  const text = `${lines.join('\n').replace(/\n*$/, '\n')}${extra.length ? `\n# Added by WebriumStudio\n${extra.join('\n')}\n` : ''}`;
  return { text, blanked, secretValues };
}

// ---------------------------------------------------------------- notes

export function exportNotes({ project, blanked, extra = [], generatedAt }) {
  const lines = [
    `# ${project.full_name}: deployment package`,
    '',
    `Exported by WebriumStudio on ${generatedAt}. This is a **production package**: \`vendor/\` is included, the frontend is already built (\`public/build/\`), and development-only files and all secrets were left out.`,
    '',
    '## Deploy',
    '',
    '1. Upload the contents of this zip to the server. The web server document root is **`public/`**, not the project root.',
    '2. Copy `.env.production.example` to `.env` and fill in the blank values (database, mail, secrets). Generate new random values for every secret; never reuse development ones.',
    '3. Make `storage/` writable by the PHP user.',
    '4. Create the database, then run `php webrium migrate` and `php webrium plugin:config:compile`.',
    '5. Add a cron entry that runs `php webrium schedule:run` every minute (mail queue and scheduled tasks).',
    '',
    '## Left blank in the env template',
    '',
    blanked.length ? blanked.map((k) => `- \`${k}\``).join('\n') : '- nothing',
    '',
    '## Not included',
    '',
    '- The database (no dump). Create it and run the migrations.',
    '- Uploaded files that only exist on the development machine, unless they are under `public/`.',
  ];
  if (extra.length) lines.push('', '## About this kind of site', '', ...extra);
  return `${lines.join('\n')}\n`;
}
