// Vitest loads twice when Windows reports the working directory with a different drive-letter case.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const cwd = fs.realpathSync.native(process.cwd());
const { status } = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(status ?? 1);
