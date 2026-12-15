import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

/** Create a working local .env on first run. Never touches an existing file. */
export function ensureLocalEnv() {
  if (fs.existsSync('.env')) return;
  const secret = randomBytes(48).toString('base64url');
  fs.writeFileSync('.env', fs.readFileSync('.env.example', 'utf8').replace('APP_SECRET=""', `APP_SECRET="${secret}"`));
  console.log('Created .env for local development with a fresh random APP_SECRET.');
}
