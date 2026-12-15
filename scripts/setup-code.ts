/**
 * Makes a new admin setup code and saves only its hash in src/server/setup-code.ts:
 *   npm run admin:setup-code
 * The code is shown once. The old one stops working when this change is deployed.
 */
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import { CODE_ALPHABET, hashSetupCode } from '@/server/setup-code';

const FILE = 'src/server/setup-code.ts';
// 21 characters from 30 is just over 100 bits.
const code = Array.from({ length: 21 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('').replace(/(.{7})(?=.)/g, '$1-');
const source = fs.readFileSync(FILE, 'utf8');
const next = source.replace(/const SETUP_CODE_HASH = '[^']*';/, `const SETUP_CODE_HASH = '${hashSetupCode(code)}';`);
if (next === source) throw new Error(`Could not find the hash in ${FILE}`);
fs.writeFileSync(FILE, next);
console.log(`\nAdmin setup code (shown once, keep it private):\n\n  ${code}\n\nCommit and deploy ${FILE} to switch to it.\n`);
