// Turns lines of text into speech with the Kokoro voice model, entirely on this machine.
// The worker starts it for a batch and it exits when done, so the model's memory is only held while recording.
//   stdin: { "lines": [{ "text": "Hey! Welcome {nˈɪʃtɑː}, to the event!", "file": "/tmp/x/0.wav" }] }
// Text in braces is already phonetic. `--check` records one line, reports its length and keeps nothing.
import { readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import { phonemize } from 'phonemizer';

const RATE = 24000;
/** How much smaller than a grown-up the speaker sounds. The model only has adult voices, and this is a doll. */
const YOUNG = 1.4;
const HERE = import.meta.dirname;
const MODEL = process.env.VOICE_MODEL || path.join(HERE, '..', '.data', 'voice', 'kokoro.onnx');
const PUNCTUATION = /(\{[^}]+\}|\s*[;:,.!?—…]+(?=\s|$)\s*)/;
// The model's own symbol table, by position.
const SYMBOLS = { '$': 0, ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '—': 9, '…': 10, ' ': 16, '̃': 17, 'ʣ': 18, 'ʥ': 19, 'ʦ': 20, 'ʨ': 21, 'ᵝ': 22, 'A': 24, 'I': 25, 'O': 31, 'Q': 33, 'S': 35, 'T': 36, 'W': 39, 'Y': 41, 'ᵊ': 42, 'a': 43, 'b': 44, 'c': 45, 'd': 46, 'e': 47, 'f': 48, 'h': 50, 'i': 51, 'j': 52, 'k': 53, 'l': 54, 'm': 55, 'n': 56, 'o': 57, 'p': 58, 'q': 59, 'r': 60, 's': 61, 't': 62, 'u': 63, 'v': 64, 'w': 65, 'x': 66, 'y': 67, 'z': 68, 'ɑ': 69, 'ɐ': 70, 'ɒ': 71, 'æ': 72, 'β': 75, 'ɔ': 76, 'ɕ': 77, 'ç': 78, 'ɖ': 80, 'ð': 81, 'ʤ': 82, 'ə': 83, 'ɚ': 85, 'ɛ': 86, 'ɜ': 87, 'ɟ': 90, 'ɡ': 92, 'ɥ': 99, 'ɨ': 101, 'ɪ': 102, 'ʝ': 103, 'ɯ': 110, 'ɰ': 111, 'ŋ': 112, 'ɳ': 113, 'ɲ': 114, 'ɴ': 115, 'ø': 116, 'ɸ': 118, 'θ': 119, 'œ': 120, 'ɹ': 123, 'ɾ': 125, 'ɻ': 126, 'ʁ': 128, 'ɽ': 129, 'ʂ': 130, 'ʃ': 131, 'ʈ': 132, 'ʧ': 133, 'ʊ': 135, 'ʋ': 136, 'ʌ': 138, 'ɣ': 139, 'ɤ': 140, 'χ': 142, 'ʎ': 143, 'ʒ': 147, 'ʔ': 148, 'ˈ': 156, 'ˌ': 157, 'ː': 158, 'ʰ': 162, 'ʲ': 164, 'ᵻ': 177 };
// Cut off from its sentence by a name, a small word would otherwise be stressed.
const WEAK = { to: 'tə', the: 'ðə', a: 'ə', and: 'ænd', of: 'əv', at: 'æt', for: 'fɚ' };

async function phonetic(text) {
  let out = '';
  for (const part of text.split(PUNCTUATION).filter(Boolean)) {
    if (part[0] === '{') out += ` ${part.slice(1, -1)} `;
    else if (PUNCTUATION.test(part) && !/[\p{L}\p{N}]/u.test(part)) out += part;
    else if (part.trim()) out += ` ${WEAK[part.trim().toLowerCase()] ?? (await phonemize(part.trim(), 'en-us')).join(' ')} `;
  }
  return out.replace(/r/g, 'ɹ').replace(/ɹɹ/g, 'ɹ').replace(/ʔn̩/g, 'tən').replace(/\s+([;:,.!?—…])/g, '$1').replace(/\s+/g, ' ').trim();
}

/** How long a person would pause there, in seconds. */
const pauseAt = (mark) => (/[.!?…]/.test(mark) ? 0.42 : 0.24);

/** Where the voice rests, as [from, to] sample positions, leaving out the silence at both ends. */
function rests(pcm, shortest) {
  const step = RATE / 100;
  const loud = [];
  for (let i = 0; i + step <= pcm.length; i += step) {
    let top = 0;
    for (let j = i; j < i + step; j++) top = Math.max(top, Math.abs(pcm[j]));
    if (top > 0.012) loud.push(i);
  }
  const gaps = [];
  for (let i = 1; i < loud.length; i++) if (loud[i] - loud[i - 1] - step >= shortest * RATE) gaps.push([loud[i - 1] + step, loud[i]]);
  return { from: loud[0] ?? 0, to: (loud.at(-1) ?? 0) + step, gaps };
}

/** Trims the ends, gives every comma and full stop its proper pause, and closes up hesitations in between. */
function paced(pcm, sounds) {
  const { from, to, gaps } = rests(pcm, 0.07);
  const start = Math.max(0, from - RATE * 0.02);
  const end = Math.min(pcm.length, to + RATE * 0.08);
  // Speech runs at an even rate, so the share of sounds before a mark says roughly when it comes. The nearest rest is its own.
  const spoken = (text) => text.replace(/[ˈˌː\s;:,.!?—…]/g, '').length;
  const wanted = new Map();
  for (const mark of sounds.slice(0, -1).matchAll(/[;:,.!?—…]+(?=\s)/g)) {
    const due = from + ((to - from) * spoken(sounds.slice(0, mark.index))) / spoken(sounds);
    const off = ([a, b]) => Math.abs((a + b) / 2 - due);
    const gap = gaps.filter((g) => !wanted.has(g) && off(g) < RATE * 0.6).sort((x, y) => off(x) - off(y))[0];
    if (gap) wanted.set(gap, pauseAt(mark[0]));
  }
  const cuts = gaps.flatMap((gap) => {
    const now = gap[1] - gap[0];
    const length = wanted.get(gap) ?? (now > RATE * 0.17 ? 0.12 : null);
    return length === null ? [] : [{ at: Math.round((gap[0] + gap[1]) / 2), add: Math.round(length * RATE) - now }];
  });
  const parts = [];
  let last = start;
  for (const { at, add } of cuts) {
    if (add >= 0) parts.push(pcm.slice(last, at), new Float32Array(add));
    else parts.push(pcm.slice(last, at + Math.ceil(add / 2)));
    last = add >= 0 ? at : at - Math.floor(add / 2);
  }
  parts.push(pcm.slice(last, end));
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) (out.set(p, offset), (offset += p.length));
  // One loudness for every recording, so joined clips sound like one take.
  const top = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0.01);
  return out.map((v) => (v * 0.85) / top);
}

/**
 * Plays the recording faster, which raises the pitch and the size of the mouth together, as in a child's voice.
 * The model speaks slower by the same amount, so the pace stays natural.
 */
function younger(pcm) {
  const out = new Float32Array(Math.floor(pcm.length / YOUNG));
  const reach = 16;
  for (let i = 0; i < out.length; i++) {
    const at = i * YOUNG;
    const mid = Math.floor(at);
    let sum = 0;
    let weight = 0;
    for (let j = Math.max(0, mid - reach + 1); j <= Math.min(pcm.length - 1, mid + reach); j++) {
      const x = (Math.PI * (j - at)) / YOUNG;
      const w = (x === 0 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * (j - at)) / (reach + 1)));
      sum += pcm[j] * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

function wav(pcm) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  pcm.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}

const voiceFile = await readFile(path.join(HERE, '..', 'assets', 'voice', 'af_heart.bin'));
const styles = new Float32Array(new Uint8Array(voiceFile).buffer);
// Without its memory pools the engine needs about half the memory, which matters on a small server.
const session = await ort.InferenceSession.create(MODEL, { enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: Math.min(4, os.availableParallelism()), interOpNumThreads: 1 });

async function record(text) {
  const sounds = await phonetic(text);
  const ids = [...sounds].map((c) => SYMBOLS[c]).filter((id) => id !== undefined).slice(0, 509);
  const { waveform } = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
    style: new ort.Tensor('float32', styles.slice(256 * ids.length, 256 * ids.length + 256), [1, 256]),
    speed: new ort.Tensor('float32', [1 / YOUNG], [1]),
  });
  return { sounds, pcm: paced(younger(waveform.data), sounds) };
}

if (process.argv.includes('--check')) {
  const { pcm, sounds } = await record('Hey! Welcome {nˈɪʃtɑː}, to the event!');
  const seconds = pcm.length / RATE;
  if (seconds < 1.5 || seconds > 8) throw new Error(`The voice sounds wrong: ${seconds.toFixed(1)} s for ${sounds}`);
  console.log(`Voice ready: ${seconds.toFixed(1)} s recorded, ${Math.round(process.resourceUsage().maxRSS / 1024)} MB used`);
} else {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  for (const { text, file } of JSON.parse(input).lines) {
    const { pcm, sounds } = await record(text);
    // Appears under its name only when complete, so the worker can keep what is finished if this is cut short.
    await writeFile(`${file}.part`, wav(pcm));
    await rename(`${file}.part`, file);
    if (process.env.VOICE_DEBUG) console.log(sounds, `${(pcm.length / RATE).toFixed(2)} s`, rests(pcm, 0.07).gaps.map(([a, b]) => `${(a / RATE).toFixed(2)}+${Math.round((b - a) / 24)}ms`).join(' '), `${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
  }
  // The engine sometimes never finishes shutting down, so end without asking it. Callers look at the files, not the exit code.
  await new Promise((resolve) => setTimeout(resolve, 50));
  process.kill(process.pid, 'SIGKILL');
}
