import type { SymbolName } from '@/lib/symbols';
import type { Idea } from './words';

/**
 * Words for T-shirts when Claude is not set up or cannot be reached. Every strength has its own symbols and lines, and
 * the notes decide which strengths are chosen. Words are matched from their beginning, in English and Hinglish; a $ at
 * the end means the whole word.
 */
type Theme = { words: string; symbols: SymbolName[]; titles: string[]; lines: string[]; details: string[] };

const THEMES: Theme[] = [
  {
    words: 'calm cool compos pressure stress panic steady stead patien firefight crisis emergenc shaant shant sabr$ dheeraj thanda',
    symbols: ['sailboat', 'lighthouse', 'anchor'], titles: ['Calm under pressure', 'Steady hands', 'Cool head'],
    lines: ['The calm in every storm', 'Breathes in, fixes it, breathes out', 'Panic has left the chat', 'Smooth sailing, any weather'],
    details: ['When things get loud, you are the one everybody looks to.', 'You make a hard day feel under control.'],
  },
  {
    words: 'problem solv fix debug bug issue troubleshoot root-cause figure resolv solution sulja hal$ jugaad',
    symbols: ['puzzle', 'wrench', 'key'], titles: ['Problem solver', 'Puzzle finisher', 'The fixer'],
    lines: ['Finds the missing piece', 'Broken yesterday, sorted today', 'Give me the hard one', 'There is always a way in'],
    details: ['You stay with a hard problem until it makes sense to everyone.', 'Things work again soon after you look at them.'],
  },
  {
    words: 'help support assist madad sahayata there-for available generous share saath',
    symbols: ['helping', 'lifebuoy', 'umbrella'], titles: ['Always there', 'First to help', 'Got your back'],
    lines: ['Ask me. I was coming anyway', 'Your problem is our problem', 'Nobody gets stuck alone', 'Help is already on the way'],
    details: ['You never let a teammate struggle alone.', 'You make time for others, also on your busiest days.'],
  },
  {
    words: 'teach taught explain mentor guid train coach onboard learn sikha seekh samjha knowledge newcomer junior fresher',
    symbols: ['cap', 'sprout', 'compass'], titles: ['Born teacher', 'Makes it click', 'Patient guide'],
    lines: ['Explains it until it clicks', 'No such thing as a silly question', 'Teaches it once, changes it for good', 'Knows the way and shows it'],
    details: ['People understand more after five minutes with you.', 'You help others grow and never make them feel slow.'],
  },
  {
    words: 'idea creativ innovat imagin design invent original think-differently out-of-the-box concept',
    symbols: ['bulb', 'palette', 'sparkles'], titles: ['Idea machine', 'Creative spark', 'Fresh eyes'],
    lines: ['Wait, I have an idea', 'Sees it before it exists', 'What if we tried it this way?', 'Turns blank pages into plans'],
    details: ['You bring the thought that nobody else had yet.', 'Good ideas turn up when you do.'],
  },
  {
    words: 'detail accura careful thorough precis quality perfect review spot catch check neat clean bareek',
    symbols: ['magnifier', 'gem', 'target'], titles: ['Sharp eye', 'Quality keeper', 'Detail detective'],
    lines: ['Finds it before it finds you', 'Good enough is not enough', 'The small things are the big things', 'Checked. Then checked again'],
    details: ['You notice what everybody else has missed.', 'Work that has been past you is work we can trust.'],
  },
  {
    words: 'fast quick speed energy energetic prompt swift instant turbo jaldi tez$',
    symbols: ['bolt', 'rocket', 'timer'], titles: ['Full speed', 'Pure energy', 'Quick mover'],
    lines: ['Already done. What is next?', 'Runs on lightning', 'Blink and it is finished', 'Zero to sorted in no time'],
    details: ['You give the whole team a push just by starting.', 'With you, things happen today.'],
  },
  {
    words: 'lead leader ownership owns responsib charge initiative proactive decision drive motivat inspir',
    symbols: ['rocket', 'crown', 'compass'], titles: ['Takes the lead', 'Self starter', 'Owns it'],
    lines: ['Leave it with me', 'Starts it. Finishes it. Shares the credit', 'Follow me, I have a plan', 'Goes first so others can follow'],
    details: ['You take things on without being asked, and see them through.', 'When you are in, everybody else is in too.'],
  },
  {
    words: 'hardwork hard-work hard dedicat commit effort persist resilien determin persever never-give mehnat mehnati lagan',
    symbols: ['mountain', 'medal', 'infinity'], titles: ['Never gives up', 'Goes the distance', 'Pure dedication'],
    lines: ['Steep hills are my favourite', 'One more try usually does it', 'Built for the long climb', 'Effort has no off switch'],
    details: ['You keep going where others would have stopped.', 'The team can see how much heart you put into your work.'],
  },
  {
    words: 'reliab depend trust consisten on-time time punctual deadline deliver promise always bharosa vishwas',
    symbols: ['shield', 'timer', 'anchor'], titles: ['Rock solid', 'Counted on daily', 'Promise keeper'],
    lines: ['Said it. Did it', 'Consider it done', 'Deadlines relax around me', 'Solid as they come'],
    details: ['When you say it will be done, nobody asks twice.', 'You are the part of the plan that never worries us.'],
  },
  {
    words: 'fun$ funny humou humor laugh joke smile cheer happy positiv mood energy-in-the-room hasmukh mazak khush mazedaar',
    symbols: ['smile', 'sun', 'coffee'], titles: ['Good company', 'Mood lifter', 'Sunshine on duty'],
    lines: ['Brings the good weather', 'Serious work, happy people', 'Mondays are better with me', 'Smiles included, no extra charge'],
    details: ['The room gets lighter when you walk in.', 'You remind us that good work can be fun.'],
  },
  {
    words: 'kind cares cared caring empath understand listen warm humble respect polite friendly nice heart dil$ accha achha achhe pyaar',
    symbols: ['heart', 'helping', 'sun'], titles: ['Big heart', 'Kind by default', 'Good listener'],
    lines: ['Kindness looks good on everyone', 'Listens first, then helps', 'People before everything', 'Soft heart, strong team'],
    details: ['People feel heard when they talk to you.', 'You treat everybody as if they mattered, because they do.'],
  },
  {
    words: 'communicat speak present client convers clear talk negotiat explain-clearly stakeholder customer',
    symbols: ['megaphone', 'feather', 'key'], titles: ['Clear voice', 'Says it well', 'Straight talker'],
    lines: ['Says it once. Everyone gets it', 'In short: sorted', 'Turns confusion into conversation', 'Clear words, calm rooms'],
    details: ['After you have spoken, everybody knows what to do.', 'You find the words the rest of us were looking for.'],
  },
  {
    words: 'teamwork team-player team-spirit together collab cooperat unity bond coordinat connect people-together mil-kar',
    symbols: ['magnet', 'puzzle', 'sun'], titles: ['Team magnet', 'Better together', 'Brings us together'],
    lines: ['We is my favourite word', 'Everyone is in when I am in', 'Better with all of us', 'Pulls people in, never pulls rank'],
    details: ['You make a group of people feel like one team.', 'Things fall into place when you are part of them.'],
  },
  {
    words: 'plan organi schedul structur manages managing prepar priorit process system track vision strateg ahead foresee',
    symbols: ['map', 'binoculars', 'telescope'], titles: ['The planner', 'Three steps ahead', 'Keeps us on track'],
    lines: ['There is a plan. I wrote it', 'Already thought of that', 'Chaos, meet calendar', 'Sees around corners'],
    details: ['You know what comes next before anybody asks.', 'With you, a big job turns into a clear list.'],
  },
  {
    words: 'skill expert technical code coding knowledge-of smart intelligen talent brillian genius excel master data analy build engineer hoshiyar',
    symbols: ['book', 'hammer', 'gem'], titles: ['True craft', 'Knows the craft', 'Built with skill'],
    lines: ['Makes hard things look easy', 'Built right the first time', 'Ask the one who knows', 'Skill you can see from here'],
    details: ['You know your work deeply, and it shows in everything you touch.', 'The rest of us learn just by watching you work.'],
  },
];

/** For people whose notes name no strength we know. */
const ANY: Theme = {
  words: '', symbols: ['star', 'medal', 'gem'], titles: ['One of the good ones', 'Hard to replace', 'A team favourite'],
  lines: ['Makes the good days better', 'You want this one on your team', 'Simply good to work with', 'Every team needs one'],
  details: ['Your teammates are glad that you are here.', 'Work is better with you in it.', 'Ask anyone who sits near you.'],
};

const hash = (text: string) => [...text].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)!) >>> 0, 7);
const starts = (words: string) => new RegExp(`(?<!\\p{L})(?:${words.split(/\s+/).map((w) => w.replace(/-/g, '[\\s-]').replace(/\$$/, '(?!\\p{L})')).join('|')})`, 'giu');
const MATCH = new Map(THEMES.map((t) => [t, starts(t.words)]));
/** Sentences that may be printed as somebody wrote them: short, friendly, and without numbers or links. */
const UNFIT = /[\d@#₹$€%/\\<>()\[\]{}"“”]|\b(?:not|no|never|nothing|none|but|although|though|however|except|less|worst|bad|hate|slow|late|lazy|rude|should|could|need|needs|improve|sometimes|salary|boss)\b|n['’]t\b|\b(?:nahi|nahin|lekin|par|kam|galat)\b/i;

/** Three ideas, the strength that the most people mention first. The same person always gets the same answer. */
export function ruleIdeas(id: string, notes: string[], names: string[] = []): Idea[] {
  const seed = hash(id);
  const known = names.flatMap((n) => n.toLowerCase().split(/\s+/)).filter((n) => n.length > 2);
  const score = (t: Theme) => notes.reduce((sum, note) => sum + (note.match(MATCH.get(t)!) ? 3 + Math.min(2, note.match(MATCH.get(t)!)!.length) : 0), 0);
  const ranked = THEMES.map((t, i) => ({ t, s: score(t), i: (i + seed) % THEMES.length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.t);
  const sentences = notes.flatMap((n) => n.split(/(?<=[.!?])\s+|\n+/)).map((s) => s.trim())
    .filter((s) => [...s].length >= 24 && [...s].length <= 95 && !UNFIT.test(s) && !s.toLowerCase().split(/[^\p{L}]+/u).some((w) => known.includes(w)));
  const used = new Set<string>();
  const pick = <T>(from: T[], salt: number) => from[(seed + salt) % from.length];
  return [0, 1, 2].map((n) => {
    const theme = ranked[n] ?? ANY;
    const symbols = theme.symbols.filter((s) => !used.has(s));
    const symbol = pick(symbols.length ? symbols : theme.symbols, n);
    const quote = theme === ANY ? undefined : sentences.find((s) => !used.has(s) && s.match(MATCH.get(theme)!));
    [symbol, quote].forEach((x) => x && used.add(x));
    return { symbol, title: pick(theme.titles, n), line: pick(theme.lines, n), detail: quote ?? pick(theme.details, n) };
  });
}
