/** Records the standard greeting next to the speech model, so a fresh server can speak before it has recorded anything. Run while the image is built. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { settingsSchemas } from '@/lib/settings-schema';
import { spokenLines } from '@/server/voice';

const dir = path.join(path.dirname(process.env.VOICE_MODEL || '.data/voice/kokoro.onnx'), 'starter');
fs.mkdirSync(dir, { recursive: true });
const lines = spokenLines(settingsSchemas.event.parse({}), null).map(({ text, key }) => ({ text, file: path.join(dir, path.basename(key)) }));
// It ends abruptly by design, so only the files count.
spawnSync(process.execPath, ['worker/speak.mjs'], { input: JSON.stringify({ lines }), stdio: ['pipe', 'inherit', 'inherit'] });
if (lines.some((l) => !fs.existsSync(l.file))) throw new Error('The standard greeting could not be recorded.');
console.log(`Recorded ${lines.length} lines.`);
process.exit(0);
