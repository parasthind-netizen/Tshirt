/**
 * One command for local work: Postgres, migrations, mail catcher, web app and worker.
 *   npm run dev                      for this computer, reloading as you edit
 *   npm run lan                      a production build that others on the office network can open
 *   npm run lan -- 192.168.8.213     the same, naming the address when the computer has several
 * Only the website is shared. The database and the mail inbox stay on this computer.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createSocket } from 'node:dgram';
import os from 'node:os';
import { ensureLocalEnv } from './lib-env';

ensureLocalEnv();
await import('dotenv/config');

/** The address this computer uses to reach the network. Connecting a UDP socket sends nothing. */
const networkAddress = () =>
  new Promise<string>((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', reject);
    socket.connect(53, '192.0.2.1', () => {
      resolve(socket.address().address);
      socket.close();
    });
  });

const lan = process.argv.includes('--lan');
if (lan) {
  const mine = Object.values(os.networkInterfaces()).flatMap((list) => list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const asked = process.argv.slice(2).find((a) => a !== '--lan');
  const address = asked ?? (await networkAddress().catch(() => mine[0]));
  if (!mine.includes(address)) {
    console.error(`${address ?? 'No address'} does not belong to this computer. Choose one of: ${mine.join(', ') || 'none found'}`);
    process.exit(1);
  }
  // Emails and admin links must open on other people's computers, so they use this address too.
  process.env.APP_URL = `http://${address}:3000`;
}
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

if (lan && spawnSync('npm run build', { stdio: 'inherit', shell: true }).status !== 0) {
  await database.stop();
  process.exit(1);
}

const children: ChildProcess[] = [
  spawn(process.execPath, ['node_modules/next/dist/bin/next', lan ? 'start' : 'dev', '-p', '3000'], { stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'worker/index.ts'], { stdio: 'inherit' }),
];
if (lan) console.log(`\nOpen on any computer in the office network: ${process.env.APP_URL}\n`);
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
