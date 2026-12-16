import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from './db';
import { getSetting } from './settings';
import { sha256, store } from './storage';
import { spokenLines, type Line } from './voice';

/** The worker's half of the doll's voice. Kept apart from voice.ts, which the website uses. */
const model = () => path.resolve(process.env.VOICE_MODEL || '.data/voice/kokoro.onnx');
/** Makes Linux hand memory back as soon as the engine frees it. Without this, recording takes 1 GB instead of 350 MB. */
const SMALL = { MALLOC_ARENA_MAX: '1', MALLOC_MMAP_THRESHOLD_: '1048576', MALLOC_TRIM_THRESHOLD_: '33554432' };
let child: ChildProcess | null = null;
let pausedUntil = 0;
let told = false;

async function record(lines: Line[]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-'));
  try {
    const jobs = lines.map((line, i) => ({ ...line, file: path.join(dir, `${i}.wav`) }));
    const problem = await new Promise<Error | null>((resolve) => {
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
      child.on('close', (code, signal) => resolve(code === 0 ? null : new Error(`speak.mjs stopped (${signal ?? code}) ${errors}`)));
    });
    let kept = 0;
    for (const { key, file } of jobs) {
      const body = await fs.readFile(file).catch(() => null);
      if (!body) continue;
      await store().put(key, body, 'audio/wav');
      await db.asset.createMany({ skipDuplicates: true, data: [{ kind: 'VOICE', key, mime: 'audio/wav', size: body.length, sha256: sha256(body) }] });
      kept++;
    }
    // On a slow machine the rest simply follows in the next round.
    if (problem && !kept) throw problem;
    return kept;
  } finally {
    child = null;
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Records whatever is missing, a few lines at a time, and drops recordings nobody needs any more. */
export async function recordGreetings(batch = 2) {
  if (Date.now() < pausedUntil) return 0;
  const event = await getSetting('event');
  const needed = new Map<string, Line>();
  if (event.greetingAloud) {
    for (const line of spokenLines(event, null)) needed.set(line.key, line);
    // Recorded for the whole roster ahead of time, so the greeting is ready the moment someone registers.
    const people = await db.employee.findMany({ where: { active: true, deletedAt: null }, select: { fullName: true }, orderBy: { registeredAt: { sort: 'desc', nulls: 'last' } } });
    for (const { fullName } of people) for (const line of spokenLines(event, fullName)) needed.set(line.key, line);
  }
  const have = new Set((await db.asset.findMany({ where: { kind: 'VOICE' }, select: { key: true } })).map((a) => a.key));
  const missing = [...needed.values()].filter((l) => !have.has(l.key));
  if (!missing.length) {
    const unused = [...have].filter((key) => !needed.has(key));
    for (const key of unused) await store().remove(key);
    if (unused.length) await db.asset.deleteMany({ where: { kind: 'VOICE', key: { in: unused } } });
    return 0;
  }
  if (!existsSync(model())) {
    if (!told) console.log('[worker] No voice model, so the doll stays silent. Run `npm run voice:model` to download it.');
    told = true;
    return 0;
  }
  try {
    return await record(missing.slice(0, batch));
  } catch (error) {
    // Something is wrong with the engine or the machine is too busy. Trying again at once would not help.
    pausedUntil = Date.now() + 10 * 60_000;
    throw error;
  }
}

/** For shutdown: the next start records the rest. */
export const stopRecording = () => void child?.kill();
