import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': path.resolve('src') } },
  test: { include: ['tests/*.test.ts'], globalSetup: 'tests/setup.ts', setupFiles: ['tests/own-db.ts'], fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000 },
});
