import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';

const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = net.connect(port, 'localhost');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

/**
 * Local Postgres without Docker or an installer. Data lives in .data/postgres.
 * If something already listens on the DATABASE_URL port, that server is used instead.
 */
export async function startLocalDb(url = new URL(process.env.DATABASE_URL!)) {
  const port = Number(url.port || 5432);
  let stop = async () => {};
  if (!(await listening(port))) {
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error(`Cannot reach the database at ${url.hostname}:${port}`);
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const dir = path.resolve('.data/postgres');
    const server = new EmbeddedPostgres({
      databaseDir: dir, port, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {},
    });
    if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) await server.initialise();
    await server.start();
    stop = () => server.stop();
  }
  await ensureDatabase(url);
  return { port, stop };
}

export async function ensureDatabase(url: URL) {
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error('Unexpected database name');
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!found.rowCount) await client.query(`CREATE DATABASE "${name}"`);
  await client.end();
}
