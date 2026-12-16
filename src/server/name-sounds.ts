/**
 * How to say a first name written in English letters. Speech engines read "Nishtha" with the th of "think" and
 * "Paras" like "Harris", so Indian names get their own rules. Returns phonetic text in braces for worker/speak.mjs,
 * the name itself where ordinary English reading is right, or null when the letters give nothing to go on.
 */
const ENGLISH = new Set('alex alexander alice andrew angela anthony ben bob brian catherine charles chris christina christopher daniel david edward elizabeth emma eric ethan faith george grace henry hope jack jacob james jane jason jennifer jessica joe john jonathan joseph joshua joy julia julie justin kate katherine kevin leo lily lucy luke maria mark martin mary mathew matthew max michael michelle monica natalie nathan nicole noah oliver olivia patrick paul peter philip rachel rebecca richard robert rose ruth ryan sam samuel sarah sean sharon simon sophia stephen steven susan thomas tom tony victor vincent walter william'.split(' '));

const CONSONANTS: [string, string][] = [
  ['singh', 'sɪŋ'], ['sinh', 'sɪŋ'], ['chh', 'tʃ'], ['ksh', 'kʃ'], ['sh', 'ʃ'], ['ch', 'tʃ'], ['th', 't'], ['dh', 'd'], ['bh', 'b'], ['gh', 'ɡ'], ['kh', 'k'],
  ['ph', 'f'], ['jh', 'dʒ'], ['zh', 'ʒ'], ['ck', 'k'], ['qu', 'kw'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['j', 'dʒ'], ['k', 'k'],
  ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'], ['s', 's'], ['t', 't'], ['v', 'v'], ['w', 'w'], ['x', 'ks'], ['y', 'j'], ['z', 'z'],
];
const VOWELS: [string, string][] = [['aa', 'ɑː'], ['ai', 'aɪ'], ['au', 'aʊ'], ['ee', 'iː'], ['ea', 'iː'], ['ei', 'eɪ'], ['ii', 'iː'], ['oo', 'uː'], ['ou', 'uː'], ['uu', 'uː']];
const KNOWN: Record<string, string> = Object.fromEntries(['mohammed', 'mohammad', 'muhammad', 'mohamed', 'mohd'].map((n) => [n, 'moʊhˈɑːməd']));
const isVowel = (c: string | undefined) => !!c && 'aeiou'.includes(c);
/** First syllables said with a long "aa": Raj, Rahul, Paras, Sagar, Hardik, Sakshi. */
const LONG_A = /^(raj|rah|rak|para|part|kaj|kart|sag|sah|sak|sar|hard|jan|jah|mans|madha|tar|vas|vani|yas|dar|shal|shan|sham)/;

export function nameSounds(name: string): string | null {
  if (/[^\p{Script=Latin}\p{M}\s.'’-]/u.test(name)) return null;
  const w = name.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();
  if (!w || w.length > 24) return null;
  // Initials such as AJ or PK are spelled out.
  if (!/[aeiouy]/.test(w) || (w.length === 2 && name.trim() === name.trim().toUpperCase())) return w.toUpperCase().split('').join(' ');
  if (KNOWN[w]) return `{${KNOWN[w]}}`;
  if (ENGLISH.has(w)) return w[0].toUpperCase() + w.slice(1);

  const out: { sound: string; vowel: boolean; long: boolean; last: boolean }[] = [];
  const add = (sound: string, vowel: boolean, last: boolean) => out.push({ sound, vowel, long: /ː|ɪ$|ʊ$/.test(sound) && sound.length > 1, last });
  for (let i = 0; i < w.length; ) {
    const rest = w.slice(i);
    const first = !out.some((s) => s.vowel);
    const yVowel = rest[0] === 'y' && !isVowel(rest[1]) && i > 0 && !isVowel(w[i - 1]);
    if (isVowel(rest[0]) || yVowel) {
      const pair = VOWELS.find(([l]) => rest.startsWith(l));
      // "ay" and "ey" are one sound unless a vowel follows: Vijay, but Ma-ya.
      const glide = /^[aeo]y(?![aeiou])/.test(rest);
      const size = pair || glide ? 2 : 1;
      const after = rest.slice(size);
      const last = !after;
      const cluster = /^[^aeiouy]{2}/.test(after) && !/^(sh|ch|th|dh|bh|gh|kh|ph|jh)([aeiouy]|$)/.test(after);
      let sound = pair?.[1] ?? (glide ? (rest[0] === 'o' ? 'ɔɪ' : 'eɪ') : '');
      if (!sound) {
        switch (rest[0]) {
          case 'a':
            sound = last || /^(h$|y[aeiou])/.test(after) || (first && LONG_A.test(w)) || (!first && (/^(nt|sh|j)$/.test(after) || (cluster && after.length > 2))) ? 'ɑː' : first ? 'ʌ' : 'ə';
            break;
          case 'e': sound = cluster ? 'ɛ' : 'eɪ'; break;
          case 'i': sound = last || /^(y|sh$)/.test(after) ? 'iː' : 'ɪ'; break;
          case 'o': sound = 'oʊ'; break;
          case 'u': sound = last ? 'uː' : 'ʊ'; break;
          default: sound = last ? 'iː' : 'ɪ';
        }
      }
      add(sound, true, last);
      i += size;
    } else {
      const [letters, sound] = CONSONANTS.find(([l]) => rest.startsWith(l))!;
      const next = w[i + letters.length];
      // A doubled letter is said once, and an h with no vowel after it is silent: Shah, Brahm.
      if (sound !== out.at(-1)?.sound && !(letters === 'h' && !isVowel(next))) add(sound, sound.includes('ɪ'), !next);
      i += letters.length;
    }
  }
  const vowels = out.filter((s) => s.vowel);
  if (!vowels.length) return null;
  // The first syllable carries the stress, unless it is short and a long one follows: Ma-NISH, Ni-SHANT.
  const stressed = vowels[1]?.long && !vowels[0].long && !vowels[1].last ? vowels[1] : vowels[0];
  return `{${out.map((s) => (s === stressed ? s.sound.replace(/(?=[ɑaeiouʌəɛɪʊɔ])/, 'ˈ') : s.sound)).join('')}}`;
}
