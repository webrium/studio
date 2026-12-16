import { ProjectError } from './names.js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 1_500_000;
export const ICON_SIZE = 512;

/**
 * Decodes a base64 string or data URL and checks it is a real 512x512 PNG
 * (signature and IHDR are read from the bytes, the declared type is not trusted).
 */
export function decodeIcon(input) {
  const base64 = String(input ?? '').replace(/^data:[^;,]*;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new ProjectError('Icon is not valid base64 data.');
  const buf = Buffer.from(base64, 'base64');
  if (buf.length > MAX_BYTES) throw new ProjectError('Icon is too large (max 1.5 MB).');
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE) || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new ProjectError('Icon must be a PNG file.');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== ICON_SIZE || height !== ICON_SIZE) {
    throw new ProjectError(`Icon must be exactly ${ICON_SIZE}x${ICON_SIZE} pixels (got ${width}x${height}).`);
  }
  return buf;
}
