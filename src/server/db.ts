import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '@/generated/prisma/client';
import { env } from './env';

const globalForDb = globalThis as unknown as { __db?: PrismaClient };

export const db =
  globalForDb.__db ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.databaseUrl, max: 10 }),
    transactionOptions: { timeout: 20_000, maxWait: 10_000 },
  });

if (!env.isProd) globalForDb.__db = db;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;
export { Prisma };

/** Plain JSON copy that Prisma accepts for a Json column. */
export const asJson = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;

export const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
