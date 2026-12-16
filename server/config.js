import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.STUDIO_DATA_DIR || path.join(ROOT, 'data');
export const DB_FILE = path.join(DATA_DIR, 'studio.sqlite');
export const WEB_DIST = path.join(ROOT, 'dist', 'web');
export const HOST = process.env.STUDIO_HOST || '127.0.0.1';
export const PORT = Number(process.env.STUDIO_PORT || 4600);

/** Max jobs the server runs at once (jobs sharing a lock key never run together). */
export const MAX_CONCURRENT_JOBS = Number(process.env.STUDIO_MAX_JOBS || 2);

/** Folders scanned for modules (colon separated in STUDIO_MODULES_DIR; default: ./modules). */
export const MODULES_DIRS = process.env.STUDIO_MODULES_DIR
  ? process.env.STUDIO_MODULES_DIR.split(path.delimiter).filter(Boolean)
  : [path.join(ROOT, 'modules')];
