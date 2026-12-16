export class ProjectError extends Error {}

const SHORT_NAME = /^[A-Za-z][A-Za-z0-9]{1,31}$/;

/**
 * Brand input rules.
 *  - short name: short English name, letters and digits, starts with a letter (2-32).
 *    It becomes the folder, database and plugin names.
 *  - full name: the display name, any language (1-80 characters).
 */
export function validateBrand({ short_name: shortName, full_name: fullName } = {}) {
  const short = String(shortName ?? '').trim();
  const full = String(fullName ?? '').trim();
  if (!SHORT_NAME.test(short)) {
    throw new ProjectError('Short name must be 2-32 English letters or digits and start with a letter (no spaces).');
  }
  // eslint-disable-next-line no-control-regex
  if (!full || full.length > 80 || /[\u0000-\u001f]/.test(full)) {
    throw new ProjectError('Full name is required (up to 80 characters).');
  }
  return { short_name: short, full_name: full };
}

/**
 * Names derived from the short name: the folder and database are the lowercase short name.
 * Project types add their own names through their `meta()` function (see docs/modules.md).
 */
export function deriveNames(shortName) {
  const slug = shortName.toLowerCase();
  return { slug, db_name: slug };
}
