import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from './db';
import { sha256, store } from './storage';
import { neededLines, VOICE_PROBLEM, type Line } from './voice';

/** The worker's half of the doll's voice. Kept apart from voice.ts, which the website uses. */
const model = () => path.resolve(process.env.VOICE_MODEL || '.data/voice/kokoro.onnx');
/** Makes Linux hand memory back as soon as the engine frees it. Without this, recording takes 1 GB instead of 350 MB. */
const SMALL = { MALLOC_ARENA_MAX: '1', MALLOC_MMAP_THRESHOLD_: '1048576', MALLOC_TRIM_THRESHOLD_: '33554432' };
let child: ChildProcess | null = null;
let pausedUntil = 0;
let told = false;

async function keep(key: string, file: string) {
  const body = await fs.readFile(file).catch(() => null);
  if (!body) return false;
  await store().put(key, body, 'audio/wav');
  await db.asset.createMany({ skipDuplicates: true, data: [{ kind: 'VOICE', key, mime: 'audio/wav', size: body.length, sha256: sha256(body) }] });
  return true;
}
/** Recordings made while the image was built (scripts/voice-starter.ts), so a new site can speak at once. */
const starter = (key: string) => path.join(path.dirname(model()), 'starter', path.basename(key));
const report = (value: string) => db.setting.upsert({ where: { key: VOICE_PROBLEM }, create: { key: VOICE_PROBLEM, value }, update: { value } });

async function record(lines: Line[]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-'));
  try {
    const jobs = lines.map((line, i) => ({ ...line, file: path.join(dir, `${i}.wav`) }));
    const problem = await new Promise<Error>((resolve) => {
      // Its own process, so the model's memory is given back afterwards. It gets no secrets, and gives way to the website.
      const { PATH, SystemRoot, TEMP } = process.env;
      child = spawn(process.execPath, [path.resolve('worker/speak.mjs')], { env: { NODE_ENV: 'production', PATH, SystemRoot, TEMP, VOICE_MODEL: model(), ...SMALL }, stdio: ['pipe', 'ignore', 'pipe'], timeout: 15 * 60_000 });
      try {
        // Linux still gives it a share when the machine is busy. Windows would give it nothing.
        if (child.pid && process.platform !== 'win32') os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW);
      } catch {
        // Not allowed here. It runs at normal priority.
      }
      let errors = '';
      child.stderr!.on('data', (d) => (errors = (errors + d).slice(-600)));
      child.stdin!.on('error', () => {});
      child.stdin!.end(JSON.stringify({ lines: jobs.map(({ text, file }) => ({ text, file })) }));
      child.on('error', resolve);
      child.on('close', (code, signal) => resolve(new Error(`speak.mjs stopped (${signal ?? code}) ${errors}`)));
    });
    let kept = 0;
    for (const { key, file } of jobs) {
      if (await keep(key, file)) kept++;
    }
    // It always ends abruptly, so what counts is what it left. Anything missing follows in the next round.
    if (!kept) throw problem;
    return kept;
  } finally {
    child = null;
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Records whatever is missing, a few lines at a time, and drops recordings nobody needs any more. */
export async function recordGreetings(batch = 2) {
  if (Date.now() < pausedUntil) return 0;
  // Print files and designs need the same memory, and somebody is waiting for those.
  const [files, designs] = await Promise.all([db.exportBatch.count({ where: { status: { in: ['QUEUED', 'BUILDING'] } } }), db.chain.count({ where: { status: 'COMPLETE', designsGeneratedAt: null, completedAt: { gt: new Date(Date.now() - 30 * 60_000) } } })]);
  if (files || designs) return 0;
  const needed = await neededLines();
  const have = new Set((await db.asset.findMany({ where: { kind: 'VOICE' }, select: { key: true } })).map((a) => a.key));
  const missing: Line[] = [];
  for (const line of needed.values()) if (!have.has(line.key) && !(await keep(line.key, starter(line.key)))) missing.push(line);
  if (!missing.length) {
    const unused = [...have].filter((key) => !needed.has(key));
    for (const key of unused) await store().remove(key);
    if (unused.length) await db.asset.deleteMany({ where: { kind: 'VOICE', key: { in: unused } } });
    return 0;
  }
  if (!existsSync(model())) {
    if (!told) console.log('[worker] No voice model, so the doll stays silent. Run `npm run voice:model` to download it.');
    if (!told) await report('The speech model is missing on this server.');
    told = true;
    return 0;
  }
  try {
    const done = await record(missing.slice(0, batch));
    await report('');
    return done;
  } catch (error) {
    // Something is wrong with the engine or the machine is too busy. Trying again at once would not help.
    pausedUntil = Date.now() + 10 * 60_000;
    await report(error instanceof Error ? error.message.slice(0, 200) : 'Unknown problem');
    throw error;
  }
}

/** For shutdown: the next start records the rest. */
export const stopRecording = () => void child?.kill();
