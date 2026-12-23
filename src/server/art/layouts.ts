import type { Issue } from '@/lib/design-spec';
import { SLIP, symbolPaths, type SymbolName } from '@/lib/symbols';
import { arcPaths, capHeight, linePath, measure, type FontName } from './fonts';

/** All drawing happens in hundredths of an inch, inside a box whose origin is the print-safe area. */
export type Box = { w: number; h: number };
export type Text = { headline: string; support: string; footer: string };
export type Ink = { ink: string; accent: string };
type Drawing = { body: string; height: number; issues: Issue[] };

const overflow = (what: string): Issue => ({
  level: 'error', code: 'overflow',
  message: `The ${what} is too long to print legibly in this layout. Shorten it or choose another layout.`,
});

/** Greedy wrap. A single word wider than the line is broken rather than allowed past the edge. */
function wrap(font: FontName, text: string, size: number, maxWidth: number) {
  const fits = (s: string) => measure(font, s) * size <= maxWidth;
  const lines: string[] = [];
  let line = '';
  let broke = false;
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && fits(`${line} ${word}`)) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    while (!fits(word) && word.length > 2) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(`${word.slice(0, cut)}-`)) cut--;
      lines.push(`${word.slice(0, cut)}-`);
      word = word.slice(cut);
      broke = true;
    }
    line = word;
  }
  if (line) lines.push(line);
  return { lines, broke };
}

/** Largest size at which the text fits the box, preferring sizes that keep words whole. */
function fit(font: FontName, text: string, box: Box, max: number, min: number, leading: number) {
  for (const allowBreak of [false, true]) {
    for (let size = max; size >= min; size -= Math.max(1, size * 0.03)) {
      const { lines, broke } = wrap(font, text, size, box.w);
      if ((!broke || allowBreak) && lines.length * size * leading <= box.h) return { lines, size, overflow: false };
    }
  }
  return { ...wrap(font, text, min, box.w), size: min, overflow: true };
}

const fill = (colour: string, d: string) => (d ? `<path fill="${colour}" d="${d}"/>` : '');

/** A symbol in both inks, with its upper left corner at x, y. */
function symbolMark(name: SymbolName, x: number, y: number, size: number, c: Ink) {
  const { outline, filled } = symbolPaths(name);
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(size / 24).toFixed(4)})"><path fill="${c.accent}" transform="translate(${SLIP} ${SLIP})" d="${filled}"/><path fill="none" stroke="${c.ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="${outline}"/></g>`;
}

export function quote(text: Text, box: Box, c: Ink, face: FontName, symbol: SymbolName | null = null): Drawing {
  const issues: Issue[] = [];
  const head = text.headline.toUpperCase();
  const markSize = 420;
  const symbolSize = Math.min(380, box.h * 0.26);
  const markHeight = symbol ? symbolSize : 165;
  const leading = 1.13;
  const fitted = fit(face, head, { w: box.w, h: box.h * (symbol ? 0.46 : 0.6) }, 250, 62, leading);
  if (fitted.overflow) issues.push(overflow('headline'));
  const cap = capHeight(face);

  let body = symbol ? symbolMark(symbol, -symbolSize * 0.06, 0, symbolSize, c) : fill(c.accent, linePath({ font: 'serif', text: '“', size: markSize, x: -14, y: 298 }));
  let y = markHeight + (symbol ? 48 : 30) + fitted.size * cap;
  for (const line of fitted.lines) {
    body += fill(c.ink, linePath({ font: face, text: line, size: fitted.size, x: 0, y }));
    y += fitted.size * leading;
  }
  y += -fitted.size * leading + 62;
  body += `<rect x="0" y="${y.toFixed(1)}" width="150" height="12" fill="${c.accent}"/>`;
  y += 12;
  if (text.support) {
    const s = fit('text', text.support, { w: box.w * 0.86, h: 190 }, 50, 30, 1.2);
    if (s.overflow) issues.push(overflow('supporting text'));
    y += 34 + s.size * 0.72;
    for (const line of s.lines) {
      body += fill(c.ink, linePath({ font: 'text', text: line, size: s.size, x: 0, y }));
      y += s.size * 1.2;
    }
    y -= s.size * 1.2;
  }
  if (text.footer) {
    const s = fit('label', text.footer.toUpperCase(), { w: box.w, h: 60 }, 44, 26, 1);
    if (s.overflow || s.lines.length > 1) issues.push(overflow('footer'));
    y += 46 + s.size * 0.72;
    body += fill(c.accent, linePath({ font: 'label', text: s.lines[0] ?? '', size: s.size, x: 0, y, tracking: 0.08 }));
  }
  return { body, height: y + 8, issues };
}

/** Split words into n consecutive groups with the most even widths. */
function balance(words: string[], n: number, face: FontName) {
  const width = (i: number, j: number) => measure(face, words.slice(i, j).join(' '));
  const ideal = width(0, words.length) / n;
  const best: { cost: number; cut: number }[][] = Array.from({ length: n + 1 }, () => []);
  best[0][0] = { cost: 0, cut: 0 };
  for (let k = 1; k <= n; k++) {
    for (let j = k; j <= words.length - (n - k); j++) {
      for (let i = k - 1; i < j; i++) {
        const previous = best[k - 1][i];
        if (!previous) continue;
        const cost = previous.cost + (width(i, j) - ideal) ** 2;
        if (!best[k][j] || cost < best[k][j].cost) best[k][j] = { cost, cut: i };
      }
    }
  }
  const lines: string[] = [];
  for (let k = n, j = words.length; k > 0; k--) {
    const { cut } = best[k][j];
    lines.unshift(words.slice(cut, j).join(' '));
    j = cut;
  }
  return lines;
}

export function stack(text: Text, box: Box, c: Ink, face: FontName, symbol: SymbolName | null = null): Drawing {
  const issues: Issue[] = [];
  const words = text.headline.toUpperCase().split(/\s+/).filter(Boolean);
  const gap = 34;
  const symbolSize = symbol ? Math.min(300, box.h * 0.2) : 0;
  const crest = symbol ? symbolSize + 44 : 0;
  const room = box.h * 0.68 - crest;
  const fontFor = (i: number): FontName => (i % 2 ? (face === 'label' ? 'display' : 'label') : face);

  // Every line is set to the full measure, so the number of lines decides the block height.
  let best: { lines: { text: string; font: FontName; size: number }[]; height: number } | undefined;
  for (let n = 1; n <= Math.min(7, words.length); n++) {
    const lines = balance(words, n, face).map((t, i) => {
      const font = fontFor(i);
      return { text: t, font, size: Math.min(560, box.w / measure(font, t)) };
    });
    const height = lines.reduce((sum, l) => sum + l.size * capHeight(l.font), 0) + gap * (n - 1);
    if (height <= room && (!best || height > best.height)) best = { lines, height };
  }
  if (!best && words.length) {
    const size = box.w / measure(face, words.join(' '));
    best = { lines: [{ text: words.join(' '), font: face, size: Math.min(size, room) }], height: room };
  }
  const lines = best?.lines ?? [];
  if (lines.some((l) => l.size < 60)) issues.push(overflow('headline'));

  let y = crest;
  let body = '';
  if (symbol) {
    // The symbol sits between two double rules, like the crest on a letterhead.
    const reach = (box.w - symbolSize) / 2 - 46;
    for (const x of [0, box.w - reach]) body += `<rect x="${x.toFixed(1)}" y="${(symbolSize / 2 - 17).toFixed(1)}" width="${reach.toFixed(1)}" height="18" fill="${c.ink}"/><rect x="${x.toFixed(1)}" y="${(symbolSize / 2 + 11).toFixed(1)}" width="${reach.toFixed(1)}" height="6" fill="${c.accent}"/>`;
    body += symbolMark(symbol, (box.w - symbolSize) / 2, 0, symbolSize, c);
  }
  lines.forEach((l, i) => {
    y += l.size * capHeight(l.font) + (i ? gap : 0);
    body += fill(i % 2 ? c.accent : c.ink, linePath({ font: l.font, text: l.text, size: l.size, x: box.w / 2, y, align: 'middle' }));
  });
  if (text.support) {
    const pad = 34;
    const s = fit('label', text.support, { w: box.w - pad * 2, h: 170 }, 60, 32, 1.15);
    if (s.overflow) issues.push(overflow('supporting text'));
    const height = s.lines.length * s.size * 1.15 + pad * 1.1;
    y += 46;
    let d = `M0 ${y}H${box.w}V${y + height}H0Z`;
    s.lines.forEach((line, i) => {
      d += linePath({ font: 'label', text: line, size: s.size, x: box.w / 2, y: y + pad * 0.55 + s.size * (0.93 + i * 1.15), align: 'middle' });
    });
    // Even-odd knocks the words out of the bar so the shirt itself shows through.
    body += `<path fill="${c.accent}" fill-rule="evenodd" d="${d}"/>`;
    y += height;
  }
  if (text.footer) {
    const s = fit('label', text.footer.toUpperCase(), { w: box.w * 0.9, h: 60 }, 42, 26, 1);
    if (s.overflow || s.lines.length > 1) issues.push(overflow('footer'));
    y += 44 + s.size * 0.72;
    body += fill(c.ink, linePath({ font: 'label', text: s.lines[0] ?? '', size: s.size, x: box.w / 2, y, align: 'middle', tracking: 0.14 }));
  }
  return { body, height: y + 4, issues };
}

const star = (x: number, y: number, r: number) =>
  `M${Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const q = i % 2 ? r * 0.42 : r;
    return `${(x + Math.cos(a) * q).toFixed(2)} ${(y + Math.sin(a) * q).toFixed(2)}`;
  }).join('L')}Z`;

export function badge(text: Text, box: Box, c: Ink, face: FontName, symbol: SymbolName | null = null): Drawing {
  const issues: Issue[] = [];
  const size = Math.min(box.w, box.h);
  const r = size / 2;
  const cx = box.w / 2;
  const ring = (radius: number, width: number, colour: string) =>
    `<circle cx="${cx}" cy="${r}" r="${radius.toFixed(1)}" fill="none" stroke="${colour}" stroke-width="${width}"/>`;
  const band = 118;
  const inner = r - band - 14;
  let body = ring(r - 8, 16, c.ink) + ring(r - 30, 5, c.accent) + ring(inner, 9, c.ink);

  const arc = (value: string, top: boolean, what: string) => {
    if (!value) return;
    const copy = value.toUpperCase();
    const tracking = 0.06;
    const cap = capHeight('label');
    // Baseline sits on opposite sides of the band for the top and bottom arcs.
    const centre = (r - 30 + inner) / 2;
    const longest = centre * Math.PI * (top ? 0.86 : 0.7);
    const s = Math.min(58, longest / measure('label', copy, tracking));
    if (s < 24) issues.push(overflow(what));
    const at = Math.max(s, 24);
    body += `<g fill="${c.accent}">${arcPaths({ font: 'label', text: copy, size: at, cx, cy: r, radius: centre + (top ? -1 : 1) * ((at * cap) / 2), top, tracking })}</g>`;
  };
  arc(text.support, true, 'top arc text');
  arc(text.footer, false, 'footer');
  const mid = (r - 30 + inner) / 2;
  body += fill(c.ink, star(cx - mid, r, 26) + star(cx + mid, r, 26));

  // Largest headline whose every line stays inside the inner circle, not just its bounding box.
  const copy = text.headline.toUpperCase();
  const cap = capHeight(face);
  const usable = inner - 46;
  const ornament = 60;
  const symbolSize = symbol ? inner * 0.52 : 0;
  // With a symbol above them, the words move down by half of what it takes.
  const drop = symbol ? (symbolSize + 40) / 2 : 0;
  let chosen: { lines: string[]; size: number } | undefined;
  for (let s = symbol ? 200 : 260; s >= 48 && !chosen; s -= 4) {
    for (const width of [1.75, 1.6, 1.4, 1.2, 1]) {
      const { lines, broke } = wrap(face, copy, s, usable * width);
      const leading = s * 1.12;
      const total = (lines.length - 1) * leading + s * cap;
      const inside = lines.every((line, i) => {
        const top = drop - total / 2 + i * leading;
        const reach = Math.max(Math.abs(top), Math.abs(top + s * cap));
        return reach < usable - (symbol ? 0 : ornament * 0.5) && (measure(face, line) * s) / 2 <= Math.sqrt(usable ** 2 - reach ** 2);
      });
      const crown = total / 2 - drop + symbolSize + 40;
      if (!broke && inside && (!symbol || crown < usable + 10)) {
        chosen = { lines, size: s };
        break;
      }
    }
  }
  if (!chosen) {
    issues.push(overflow('headline'));
    chosen = { lines: wrap(face, copy, 48, usable * 1.4).lines, size: 48 };
  }
  const { lines, size: s } = chosen;
  const total = (lines.length - 1) * s * 1.12 + s * cap;
  lines.forEach((line, i) => {
    body += fill(c.ink, linePath({ font: face, text: line, size: s, x: cx, y: r + drop - total / 2 + s * cap + i * s * 1.12, align: 'middle' }));
  });
  const free = usable - total / 2;
  if (symbol) body += symbolMark(symbol, cx - symbolSize / 2, r + drop - total / 2 - 40 - symbolSize, symbolSize, c);
  else if (free > 110) {
    const y = r + total / 2 + Math.min(free * 0.5, 90);
    const top = r - total / 2 - Math.min(free * 0.5, 90);
    body += fill(c.accent, `${star(cx, y, 20)}${star(cx - 62, y, 13)}${star(cx + 62, y, 13)}`);
    body += `<rect x="${cx - 70}" y="${(top - 4).toFixed(1)}" width="140" height="8" fill="${c.accent}"/>`;
  }
  return { body, height: size, issues };
}

/**
 * A teammate's words as they wrote them: a quotation mark, the words as large as they fit with their paragraphs kept,
 * and who wrote them underneath. Long notes get smaller type, down to what still reads on a shirt.
 */
export function letter(text: Text, box: Box, c: Ink, face: FontName): Drawing {
  const issues: Issue[] = [];
  const paragraphs = text.headline.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
  const mark = 230;
  const markHeight = 120;
  const signature = text.footer ? 110 : 0;
  const room = { w: box.w, h: box.h - markHeight - signature - 40 };
  const leading = 1.28;
  const gap = 0.55;
  const layout = (size: number) => {
    const lines = paragraphs.map((p) => wrap(face, p, size, room.w));
    const height = lines.reduce((sum, l) => sum + l.lines.length * size * leading, 0) + Math.max(0, lines.length - 1) * size * gap;
    return { lines, height, broke: lines.some((l) => l.broke) };
  };
  let size = 150;
  let set = layout(size);
  while (size > 34 && (set.height > room.h || set.broke)) set = layout((size = Math.max(34, size - Math.max(1, size * 0.04))));
  if (set.height > room.h) issues.push(overflow('text'));
  const cap = capHeight(face);
  let body = fill(c.accent, linePath({ font: 'serif', text: '“', size: mark, x: -8, y: 172 }));
  let y = markHeight + 30 + size * cap;
  set.lines.forEach((paragraph, i) => {
    for (const line of paragraph.lines) {
      body += fill(c.ink, linePath({ font: face, text: line, size, x: 0, y }));
      y += size * leading;
    }
    if (i < set.lines.length - 1) y += size * gap;
  });
  y -= size * leading;
  if (text.footer) {
    const s = fit('label', text.footer.toUpperCase(), { w: box.w, h: 60 }, 50, 28, 1);
    y += 64 + s.size * 0.72;
    body += `<rect x="0" y="${(y - s.size * 0.36 - 6).toFixed(1)}" width="70" height="10" fill="${c.accent}"/>`;
    body += fill(c.accent, linePath({ font: 'label', text: s.lines[0] ?? '', size: s.size, x: 96, y, tracking: 0.08 }));
  }
  return { body, height: y + 10, issues };
}

/** Text under a picture, centred: the main line large, a smaller line under it. Used where people make their own design. */
export function caption(text: Text, box: Box, c: Ink, face: FontName): Drawing {
  const issues: Issue[] = [];
  let body = '';
  let y = 0;
  if (text.headline) {
    const head = fit(face, text.headline.toUpperCase(), { w: box.w, h: Math.min(box.h * 0.7, 420) }, 210, 54, 1.08);
    if (head.overflow) issues.push(overflow('main line'));
    const cap = capHeight(face);
    y += head.size * cap;
    for (const line of head.lines) {
      body += fill(c.ink, linePath({ font: face, text: line, size: head.size, x: box.w / 2, y, align: 'middle' }));
      y += head.size * 1.08;
    }
    y -= head.size * 1.08;
  }
  if (text.support) {
    const s = fit('text', text.support, { w: box.w * 0.9, h: 200 }, 56, 30, 1.2);
    if (s.overflow) issues.push(overflow('smaller line'));
    if (text.headline) {
      y += 34;
      body += `<rect x="${(box.w / 2 - 60).toFixed(1)}" y="${y.toFixed(1)}" width="120" height="10" fill="${c.accent}"/>`;
      y += 10 + 36;
    }
    y += s.size * 0.72;
    for (const line of s.lines) {
      body += fill(c.ink, linePath({ font: 'text', text: line, size: s.size, x: box.w / 2, y, align: 'middle' }));
      y += s.size * 1.2;
    }
    y -= s.size * 1.2;
  }
  return { body, height: y + 8, issues };
}
