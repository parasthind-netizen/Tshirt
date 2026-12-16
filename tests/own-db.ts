import pg from 'pg';

/** Every test file works in its own fresh copy of the migrated database, so files never see each other's data. */
const url = new URL(process.env.DATABASE_URL!);
const name = `techsara_test_${process.pid}_${Date.now()}`;
const root = new URL(url);
root.pathname = '/postgres';
const client = new pg.Client({ connectionString: root.toString() });
await client.connect();
await client.query(`CREATE DATABASE ${name} TEMPLATE ${url.pathname.slice(1)}`);
await client.end();
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.toString();
