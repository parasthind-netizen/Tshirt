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

/** The greeting as someone would say it. Without a name it simply leaves the name out. */
export function spokenLines(event: Pick<Settings['event'], 'greeting' | 'companyName' | 'title'>, name: string | null): Line[] {
  const sounds = name && nameSounds(firstWord(name));
  const lines = greetingLines(event.greeting, { first_name: NAME, company_name: firstWord(event.companyName), event_title: event.title });
  return lines.flatMap((line, i) => {
    let text = line.replace(/[“”"«»*_#{}[\]()]/g, '').replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
    for (const [word, said] of SAY) text = text.replace(word, said);
    // People rest for a moment after a name.
    text = sounds
      ? text.replace(new RegExp(`${NAME}(?=\\s+[\\p{L}{])`, 'gu'), () => `${sounds},`).replaceAll(NAME, () => sounds)
      : text.replace(new RegExp(`\\s*${NAME}`, 'g'), '').replace(/^[\s,;:.!?-]+/, '');
    if (!/[.!?…]$/.test(text)) text += '.';
    if (i === 0) text = text.replace(/\.$/, '!');
    return /\p{L}/u.test(text) ? [{ text, key: `voice/${sha256(`${VOICE}|${text}`)}.wav` }] : [];
  });
}

const recorded = async (lines: Line[]) => lines.length > 0 && (await db.asset.count({ where: { key: { in: lines.map((l) => l.key) } } })) === new Set(lines.map((l) => l.key)).size;

/** The recordings to play for this person: with their name if it has been recorded, else the general greeting, else nothing. */
export async function greetingFor(name: string) {
  const event = await getSetting('event');
  if (!event.greetingAloud) return null;
  for (const lines of [spokenLines(event, name), spokenLines(event, null)]) {
    if (await recorded(lines)) return { lines, version: sha256(lines.map((l) => l.key).join()).slice(0, 16) };
  }
  return null;
}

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
