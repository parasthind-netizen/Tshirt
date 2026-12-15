import { ensureLocalEnv } from './lib-env';

ensureLocalEnv();
await import('dotenv/config');
const { startLocalDb } = await import('./lib-db');
const { port, stop } = await startLocalDb();
console.log(`Postgres ready on port ${port}. Press Ctrl+C to stop.`);
const end = () => stop().finally(() => process.exit(0));
process.on('SIGINT', end);
process.on('SIGTERM', end);
setInterval(() => {}, 1 << 30);
