import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` runs at install time, before any .env exists, so fall back to the local dev URL.
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://techsara:techsara@localhost:54329/techsara_event' },
});
