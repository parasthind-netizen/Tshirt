/** One command for local work: Postgres, migrations, mail catcher, web app and worker. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { ensureLocalEnv } from './lib-env';

ensureLocalEnv();
await import('dotenv/config');
const { startLocalDb } = await import('./lib-db');
const { startMailCatcher } = await import('./lib-mail');

const database = await startLocalDb();
console.log(`Postgres ready on port ${database.port}`);
const migrated = spawnSync('npx prisma migrate deploy', { stdio: 'inherit', shell: true });
if (migrated.status !== 0) {
  await database.stop();
  process.exit(1);
}
await startMailCatcher().then(
  () => console.log('Mail inbox: http://localhost:8025'),
  (error) => console.warn(`Mail catcher not started (${error.code}). Another one may already be running.`),
);

const children: ChildProcess[] = [
  spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev'], { stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'worker/index.ts'], { stdio: 'inherit' }),
];
let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  children.forEach((c) => c.kill());
  await database.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
children.forEach((c) => c.on('exit', shutdown));
