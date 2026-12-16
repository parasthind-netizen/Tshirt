import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { ensureLocalEnv } from '../scripts/lib-env';

/** Tests run against a separate real Postgres database that is rebuilt each time. */
export default async function setup() {
  ensureLocalEnv();
  await import('dotenv/config');
  const { startLocalDb } = await import('../scripts/lib-db');
  const url = new URL(process.env.DATABASE_URL!);
  const { stop } = await startLocalDb(new URL(url));
  url.pathname = '/techsara_test';
  const { default: pg } = await import('pg');
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  // The main one, and the copies that earlier runs left behind.
  const { rows } = await client.query<{ datname: string }>("SELECT datname FROM pg_database WHERE datname ~ '^techsara_test(_[0-9_]+)?$'");
  for (const { datname } of rows) await client.query(`DROP DATABASE ${datname} WITH (FORCE)`);
  await client.query('CREATE DATABASE techsara_test');
  await client.end();
  fs.rmSync('.data/test-storage', { recursive: true, force: true });
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), LOCAL_STORAGE_DIR: './.data/test-storage', STORAGE_DRIVER: 'local', MAIL_CATCHER_URL: 'smtp://localhost:11025', ADMIN_SETUP_CODE_HASH: createHash('sha256').update('techsara-setup-code:TESTCODE234').digest('hex'), APP_SECRET: 'test-secret-test-secret-test-secret-test', APP_URL: 'http://localhost:3000',
  });
  execSync('npx prisma migrate deploy', { stdio: 'pipe' });
  return stop;
}
