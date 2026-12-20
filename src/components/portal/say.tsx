'use client';
import { Fragment } from 'react';

/**
 * Her words in a speech bubble beside her, each lighting up as she says it. All of them are there from the start, faint,
 * so the bubble keeps its size while she talks.
 */
export type Spot = { left: number; top: number; side: 'right' | 'above' | 'below' | 'foot'; width: number };

const READ = 0.3; // seconds per word when there is no sound
const PAUSE = 0.6; // between paragraphs when there is no sound

/** When each word starts, in seconds. With her recording, its quiet stretches mark where the paragraphs meet. */
export function timeline(paragraphs: string[][], quiet: number[] = [], length = 0): number[][] {
  const perSecond = 30;
  const loud = quiet.map((v) => v > 0.02);
  const first = loud.indexOf(true);
  const last = loud.lastIndexOf(true);
  // Spans of speech: split where it is quiet for more than half a second.
  const gaps: [number, number][] = [];
  for (let i = Math.max(0, first), run = -1; i <= last; i++) {
    if (!loud[i] && run < 0) run = i;
    if (loud[i] && run >= 0) {
      if (i - run >= perSecond * 0.45) gaps.push([run, i]);
      run = -1;
    }
  }
  const cuts = gaps.sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, paragraphs.length - 1).sort((a, b) => a[0] - b[0]);
  const voiced = length > 0 && first >= 0 && cuts.length === paragraphs.length - 1;
  let clock = 0;
  return paragraphs.map((words, p) => {
    const weight = (w: string) => [...w].length + (/[.!?…]$/.test(w) ? 6 : /[,;:]$/.test(w) ? 3 : 1);
    const total = words.reduce((sum, w) => sum + weight(w), 0) || 1;
    let from: number;
    let to: number;
    if (voiced) {
      from = (p === 0 ? first : cuts[p - 1][1]) / perSecond;
      to = (p === paragraphs.length - 1 ? last : cuts[p][0]) / perSecond;
    } else {
      from = clock;
      to = from + words.length * READ;
      clock = to + PAUSE;
    }
    let done = 0;
    return words.map((w) => {
      const at = from + (done / total) * (to - from);
      done += weight(w);
      return at;
    });
  });
}

/** `at` counts the words already begun, across paragraphs: 0 before she starts, the number of words once she is done. */
export function Say({ paragraphs, at, spot, live, done = false }: { paragraphs: string[][]; at: number; spot: Spot; live: boolean; done?: boolean }) {
  const long = paragraphs.flat().join(' ').length > 150;
  let n = 0;
  return (
    <div className={`doll-caption say ${long ? 'say-long' : ''} ${done ? 'say-done' : ''}`} data-side={spot.side} style={{ left: spot.left, top: spot.top, width: spot.width }} aria-hidden>
      <span className={`say-wave ${live ? 'on' : ''}`}><i /><i /><i /><i /></span>
      {paragraphs.map((words, p) => (
        <p key={p} className={p === 0 ? 'say-lead' : 'say-rest'}>
          {words.map((w, i) => {
            const k = n++;
            return <Fragment key={i}><span className={`w ${k < at - 1 ? 'said' : k === at - 1 ? 'saying' : 'coming'}`}>{w}</span>{i < words.length - 1 ? ' ' : ''}</Fragment>;
          })}
        </p>
      ))}
    </div>
  );
}

/** How many words have begun by this moment. */
export const begun = (times: number[][], now: number) => times.flat().filter((t) => t <= now + 0.04).length;

/**
 * Where the bubble goes: beside her where there is room, else above or below her, whichever has room for it. On a
 * screen too short for either it sits over her side, below her face, or on a phone at the foot of the screen. `text`
 * is what she says, by paragraph, to judge how tall the bubble will be.
 */
export function spotFor(doll: DOMRect, frame: DOMRect, text: string[]): Spot {
  const room = innerWidth - doll.right;
  const [lead = '', ...rest] = text;
  const more = rest.join(' ');
  const need = (width: number) => 44 + Math.ceil(([...lead].length * 10.5) / (width - 56)) * 25 + (more ? 9 + Math.ceil(([...more].length * 8.4) / (width - 56)) * 23 : 0);
  if (room >= 300) {
    const width = Math.min(innerWidth >= 1600 ? 500 : 440, room - 28);
    return { side: 'right', width, left: doll.right - doll.width * 0.1 - frame.left, top: Math.max(16, doll.top + doll.height * 0.07) - frame.top };
  }
  const width = Math.min(innerWidth - 32, 400);
  const left = Math.min(Math.max(12, doll.left + doll.width / 2 - width / 2), innerWidth - width - 12) - frame.left;
  const above = doll.top;
  const below = innerHeight - doll.bottom;
  if (Math.max(above, below) >= need(width) + 12) {
    return above >= below
      ? { side: 'above', width, left, top: doll.top + doll.height * 0.06 - frame.top }
      : { side: 'below', width, left, top: doll.bottom - doll.height * 0.06 - frame.top };
  }
  // At the foot of the screen, growing upwards, so that it never runs off a short phone.
  if (innerWidth < 640) return { side: 'foot', width, left, top: innerHeight - 14 - frame.top };
  const wide = Math.min(400, innerWidth - 32);
  const from = Math.max(doll.left + doll.width * 0.45, innerWidth - 16 - wide);
  return { side: 'right', width: innerWidth - 16 - from, left: from - frame.left, top: Math.min(doll.top + doll.height * 0.42, innerHeight - 16 - need(wide)) - frame.top };
}
