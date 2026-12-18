import { firstWord, greetingLines } from '@/lib/greeting';
import type { Settings } from '@/lib/settings-schema';
import { db } from './db';
import { nameSounds } from './name-sounds';
import { getSetting } from './settings';
import { sha256, store } from './storage';

/**
 * The doll's voice. The worker records each line once with a speech model that runs on this server, so no name is
 * ever sent to a speech company. A line without a name is shared by everyone. Change VOICE to record all of them again.
 */
const VOICE = 'kokoro-doll-1';
const RATE = 24000;
const HEADER = 44;
/** The rest between two paragraphs, in seconds. */
const BETWEEN = 0.65;

const NAME = '';
/** Words the speech model cannot guess. */
const SAY: [RegExp, string][] = [[/\btechsara\b/gi, '{tˌɛksˈɑːɹə}']];

export type Line = { text: string; key: string };

/** "Priya's" said the way the name is, with the 's on the end. */
function sayName(word: string, owner: boolean) {
  const sounds = nameSounds(word);
  if (!sounds?.startsWith('{')) return null;
  const inner = sounds.slice(1, -1);
  return `{${inner}${!owner ? '' : /(s|z|ʃ|ʒ)$/.test(inner) ? 'ɪz' : /[ptkfθ]$/.test(inner) ? 's' : 'z'}}`;
}

/** Words that may be someone's first name: capitalised, like "Priya" or "Priya's". */
const CAPITALISED = /(?<!\p{L})(\p{Lu}\p{Ll}{1,23})(?:['’]s)?(?!\p{L})/gu;

/**
 * The greeting as someone would say it. Without a name it simply leaves the name out. `others` are first names from the
 * roster that the text itself mentions, such as whose birthday it is. They are said like the names they are.
 */
export function spokenLines(event: Pick<Settings['event'], 'greeting' | 'companyName' | 'title'>, name: string | null, others: ReadonlySet<string> = new Set()): Line[] {
  const sounds = name && nameSounds(firstWord(name));
  const lines = greetingLines(event.greeting, { first_name: NAME, company_name: firstWord(event.companyName), event_title: event.title });
  return lines.flatMap((line, i) => {
    let text = line.replace(/[“”"«»*_#{}[\]()]/g, '').replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
    for (const [word, said] of SAY) text = text.replace(word, said);
    if (others.size) text = text.replace(CAPITALISED, (whole, word: string) => (others.has(word.toLowerCase()) && sayName(word, whole.length > word.length)) || whole);
    // People rest for a moment after a name.
    text = sounds
      ? text.replace(new RegExp(`${NAME}(?=\\s+[\\p{L}{])`, 'gu'), () => `${sounds},`).replaceAll(NAME, () => sounds)
      : text.replace(new RegExp(`\\s*${NAME}`, 'g'), '').replace(/^[\s,;:.!?-]+/, '');
    if (!/[.!?…]$/.test(text)) text += '.';
    if (i === 0) text = text.replace(/\.$/, '!');
    return /\p{L}/u.test(text) ? [{ text, key: `voice/${sha256(`${VOICE}|${text}`)}.wav` }] : [];
  });
}

/** First names from the roster that the greeting mentions, looked up at most once a minute. */
let mentioned: { text: string; at: number; names: Promise<Set<string>> } | null = null;
export function namesInGreeting(text: string) {
  if (mentioned?.text === text && Date.now() - mentioned.at < 60_000) return mentioned.names;
  const words = [...new Set([...text.replace(/\{\{[^}]*\}\}/g, ' ').matchAll(CAPITALISED)].map((m) => m[1].toLowerCase()))];
  const names = !words.length ? Promise.resolve(new Set<string>()) : db.employee
    .findMany({ where: { deletedAt: null, OR: words.map((w) => ({ fullName: { startsWith: w, mode: 'insensitive' as const } })) }, select: { fullName: true }, take: 500 })
    .then((people) => new Set(people.map((p) => firstWord(p.fullName).toLowerCase()).filter((n) => words.includes(n))));
  mentioned = { text, at: Date.now(), names };
  names.catch(() => (mentioned = null));
  return names;
}

const recorded = async (lines: Line[]) => lines.length > 0 && (await db.asset.count({ where: { key: { in: lines.map((l) => l.key) } } })) === new Set(lines.map((l) => l.key)).size;

/** The recordings to play for this person: with their name if it has been recorded, else the general greeting, else nothing. */
export async function greetingFor(name: string) {
  const event = await getSetting('event');
  if (!event.greetingAloud) return null;
  const others = await namesInGreeting(event.greeting);
  for (const lines of [spokenLines(event, name, others), spokenLines(event, null, others)]) {
    if (await recorded(lines)) return { lines, version: sha256(lines.map((l) => l.key).join()).slice(0, 16) };
  }
  return null;
}

/** Every line that has to be recorded: the general greeting first, then one per name on the roster, starting with the people added last. */
export async function neededLines() {
  const event = await getSetting('event');
  const needed = new Map<string, Line>();
  if (!event.greetingAloud) return needed;
  const others = await namesInGreeting(event.greeting);
  for (const line of spokenLines(event, null, others)) needed.set(line.key, line);
  const people = await db.employee.findMany({ where: { active: true, deletedAt: null }, select: { fullName: true }, orderBy: { createdAt: 'desc' } });
  // Someone may register under another name than the roster has. Their code email takes a moment, which is enough to record it.
  const registering = await db.otpCode.findMany({ where: { purpose: 'REGISTRATION', consumedAt: null, expiresAt: { gt: new Date() } }, select: { payload: true }, orderBy: { createdAt: 'desc' }, take: 50 });
  const typed = registering.flatMap(({ payload }) => (payload && typeof payload === 'object' && 'fullName' in payload && typeof payload.fullName === 'string' ? [payload.fullName] : []));
  for (const name of [...typed, ...people.map((p) => p.fullName)]) for (const line of spokenLines(event, name, others)) needed.set(line.key, line);
  return needed;
}

/** Where the worker leaves word that recording fails. */
export const VOICE_PROBLEM = 'voiceProblem';

export async function voiceState() {
  const needed = [...(await neededLines()).keys()];
  const [ready, problem] = await Promise.all([db.asset.count({ where: { key: { in: needed } } }), db.setting.findUnique({ where: { key: VOICE_PROBLEM } })]);
  return { ready, total: needed.length, problem: ready < needed.length && typeof problem?.value === 'string' ? problem.value || null : null };
}
export type VoiceState = Awaited<ReturnType<typeof voiceState>>;

/** Joins recordings into one, with a rest between paragraphs. */
export async function joinLines(lines: Line[]) {
  const clips = await Promise.all(lines.map(async ({ key }) => (await store().get(key)).subarray(HEADER)));
  const rest = Buffer.alloc(Math.round(BETWEEN * RATE) * 2);
  const sound = Buffer.concat(clips.flatMap((clip, i) => (i ? [rest, clip] : [clip])));
  const header = Buffer.from((await store().get(lines[0].key)).subarray(0, HEADER));
  header.writeUInt32LE(36 + sound.length, 4);
  header.writeUInt32LE(sound.length, 40);
  return Buffer.concat([header, sound]);
}
