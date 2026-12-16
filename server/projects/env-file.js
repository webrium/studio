/*
 * Minimal .env editing that keeps the file's own formatting.
 * Webrium's .env uses `KEY = value` lines; values with spaces or special
 * characters are wrapped in double quotes.
 */

export function quoteEnvValue(value) {
  const v = String(value);
  if (/[\r\n"]/.test(v)) throw new Error('A .env value cannot contain quotes or line breaks.');
  return /^[A-Za-z0-9_.:/,@+\-]*$/.test(v) ? v : `"${v}"`;
}

const lineKey = (line) => /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1] ?? null;

/** Reads `KEY = value` pairs from a block of text, ignoring comments and blank lines (raw values). */
export function parseEnvBlock(text) {
  const pairs = [];
  for (const line of text.split(/\r?\n/)) {
    const key = lineKey(line);
    if (!key || /^\s*#/.test(line)) continue;
    pairs.push([key, line.slice(line.indexOf('=') + 1).trim()]);
  }
  return pairs;
}

/**
 * Applies `updates` (key -> raw value) to .env text: existing keys are changed in
 * place, new keys are appended under `sectionTitle`. Returns the new text.
 */
export function applyEnv(text, updates, sectionTitle) {
  const lines = text.length ? text.split(/\r?\n/) : [];
  const pending = new Map(updates);
  for (let i = 0; i < lines.length; i++) {
    const key = lineKey(lines[i]);
    if (key && !/^\s*#/.test(lines[i]) && pending.has(key)) {
      lines[i] = `${key} = ${pending.get(key)}`;
      pending.delete(key);
    }
  }
  while (lines.length && lines.at(-1) === '') lines.pop();
  if (pending.size) {
    if (lines.length) lines.push('');
    if (sectionTitle) lines.push(`# ${sectionTitle}`);
    for (const [key, value] of pending) lines.push(`${key} = ${value}`);
  }
  return `${lines.join('\n')}\n`;
}
