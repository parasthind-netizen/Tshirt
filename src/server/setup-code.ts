import { createHash } from 'node:crypto';

/**
 * The setup code lets the first admin in before any email server exists. Only its SHA-256 is kept here. That is safe
 * in a public repository because the code carries 100 random bits, so it cannot be worked out from the hash.
 * Replace it with `npm run admin:setup-code`. A server can override it with ADMIN_SETUP_CODE_HASH, or set that to "off".
 */
const SETUP_CODE_HASH = 'e1e9064c12618b2916e96d1c85c060e1a08c0018d0dc839d6b674a183332acd8';

/** No 0/O or 1/I/L mix-ups: people type this by hand. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export const hashSetupCode = (code: string) => createHash('sha256').update(`techsara-setup-code:${code.toUpperCase().replace(/[^0-9A-Z]/g, '')}`).digest('hex');

/** Null when no usable code is configured. */
export function setupCodeHash() {
  const hash = (process.env.ADMIN_SETUP_CODE_HASH || SETUP_CODE_HASH).toLowerCase();
  return /^[0-9a-f]{64}$/.test(hash) ? hash : null;
}
