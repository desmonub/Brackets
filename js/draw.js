// Draws a sheet for paper or for a picture. The page builds its own sheet from
// HTML; this one turns the same layout into plain lines and text, as SVG for
// the printer and on a canvas for a saved image.

import { THIRD, matchEntrants, matchPick, matchScore, slotEntrant, winner } from './bracket.js';
import { layoutSheet, pathOf, printPages, sheetInk } from './layout.js';

export const FAMILY = "'Encode Sans', 'Segoe UI', system-ui, sans-serif";
const PAD = 36;
const HEAD = 84;

const PAPER = { bg: '#ffffff', ink: '#000000', soft: '#444444', line: '#000000', mark: '#e4e4e4', markInk: '#000000', markLine: '#000000' };

// ---------- measuring ----------

let ruler;
const fontOf = (size, weight) => `${weight} ${size}px ${FAMILY}`;
export function textWidth(text, size, weight = 400) {
  ruler ??= document.createElement('canvas').getContext('2d');
  ruler.font = fontOf(size, weight);
  if ('fontStretch' in ruler) ruler.fontStretch = 'semi-condensed';
  return ruler.measureText(text).width;
}

function fit(text, size, weight, max) {
  if (textWidth(text, size, weight) <= max) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && textWidth(`${chars.join('')}…`, size, weight) > max) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

// ---------- the drawing, as a list of marks ----------

function sheetMarks(b, layout, theme, { label = '', step = 0 } = {}) {
  const marks = [];
  const text = (s, x, y, size, { weight = 400, color = theme.ink, anchor = 'start', max = Infinity } = {}) => {
    if (s) marks.push({ kind: 'text', s: fit(s, size, weight, max), x, y, size, weight, color, anchor });
  };
  const champion = winner(b);
  // Light rules first, then the heavy ones, then the winner's route, then names.
  const ink = sheetInk(b, layout, { route: champion, step });
  for (const [part, color] of [['line', theme.line], ['won', theme.ink], ['mark', theme.mark], ['marked', theme.markLine]]) {
    if (ink[part].length) marks.push({ kind: 'path', d: pathOf(ink[part]), color });
  }

  if (b.title || label) {
    const w = label ? textWidth(label, 15) + 24 : 0;
    text(b.title || 'Bracket', 0, -46, 26, { weight: 600, max: layout.width - w });
    text(label, layout.width, -46, 15, { color: theme.soft, anchor: 'end' });
  }
  for (const c of layout.cols) {
    const at = c.centred ? [c.x + c.w / 2, 'middle'] : c.mirror ? [c.x + c.w - 10, 'end'] : [c.x + 10, 'start'];
    text(c.label, at[0], -12, 13, { color: theme.soft, anchor: at[1] });
  }

  const name = (entrant, x, y, w, { mirror = false, won = null, score = '', seed = false, bye = false, marked = false }) => {
    const weight = won ? 600 : 400;
    const soft = marked ? theme.markInk : theme.soft;
    const color = marked ? theme.markInk : won === false ? theme.soft : theme.ink;
    const from = mirror ? x + w - 10 : x + 10;
    const dir = mirror ? -1 : 1;
    const anchor = mirror ? 'end' : 'start';
    let start = from;
    if (seed) {
      text(String(entrant + 1), from, y - 8, 11, { color: soft, anchor });
      start += 20 * dir;
    }
    const tail = bye ? 'Bye' : score;
    const tailW = tail ? textWidth(tail, bye ? 12 : 14, weight) + 10 : 0;
    text(b.names[entrant], start, y - 8, 15, { weight, color, anchor, max: w - 20 - tailW - Math.abs(start - from) });
    text(tail, mirror ? x + 10 : x + w - 10, y - 8, bye ? 12 : 14, { weight, color: bye ? soft : color, anchor: mirror ? 'start' : 'end' });
  };

  for (const s of layout.slots) {
    const entrant = slotEntrant(b, s.r, s.i);
    const isMatch = s.r < b.picks.length;
    const pick = isMatch ? matchPick(b, s.r, s.m) : null;
    const won = pick === null ? null : pick === s.side;
    const marked = entrant !== null && entrant === champion;
    if (entrant !== null) {
      name(entrant, s.x, s.y, s.w, {
        mirror: s.mirror,
        won,
        marked,
        bye: s.bye,
        seed: b.seeded && s.r === 0,
        score: isMatch && !s.bye ? matchScore(b, s.r, s.m)[s.side] : '',
      });
    }
  }

  const w = layout.winner;
  if (w && champion !== null) {
    const at = w.centred ? w.x + w.w / 2 : w.x + 10;
    let size = 24;
    while (size > 15 && textWidth(b.names[champion], size, 600) > w.w - 24) size -= 1;
    text(b.names[champion], at, w.y - 14, size, { weight: 600, color: theme.markInk, anchor: w.centred ? 'middle' : 'start', max: w.w - 24 });
  }

  const t = layout.third;
  if (t) {
    text('Third place', t.x + 10, t.labelY, 13, { color: theme.soft });
    [0, 1].forEach((side) => {
      const y = side ? t.y2 : t.y1;
      const entrant = matchEntrants(b, THIRD)[side];
      const won = b.thirdPick === null ? null : b.thirdPick === side;
      if (entrant !== null) name(entrant, t.x, y, t.w, { won, score: matchScore(b, THIRD)[side] });
    });
  }
  return marks;
}

// ---------- paper ----------

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

export function svgPages(b, colW) {
  return printPages(b, colW).map(({ label, layout }) => {
    // A short draw on a wide sheet would be blown up to poster size, so the
    // drawing never gets narrower than a comfortable page.
    const w = Math.max(layout.width + PAD * 2, 900);
    const h = layout.height + HEAD + PAD;
    const svg = node('svg', { viewBox: `${-PAD} ${-HEAD} ${w} ${h}`, preserveAspectRatio: 'xMinYMin meet', role: 'img' });
    for (const m of sheetMarks(b, layout, PAPER, { label })) {
      if (m.kind === 'path') svg.append(node('path', { d: m.d, fill: m.color }));
      if (m.kind === 'text') {
        const t = node('text', { x: m.x, y: m.y, fill: m.color, 'font-size': m.size, 'font-weight': m.weight, 'text-anchor': m.anchor });
        t.textContent = m.s;
        svg.append(t);
      }
    }
    return svg;
  });
}

// ---------- picture ----------

export async function sheetImage(b, { colW, split, theme }) {
  // Names in other alphabets come from font files that may not be in yet.
  const all = b.names.join('') + b.title;
  await Promise.all([400, 600].map((w) => document.fonts.load(fontOf(16, w), all))).catch(() => {});
  const layout = layoutSheet(b, { colW, split });
  const w = layout.width + PAD * 2;
  const h = layout.height + HEAD + PAD;
  // Phones refuse canvases over about 16 million pixels.
  const scale = Math.min(2, Math.sqrt(16e6 / (w * h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(Math.round(PAD * scale) / scale, Math.round(HEAD * scale) / scale);
  for (const m of sheetMarks(b, layout, theme, { step: 1 / scale })) {
    if (m.kind === 'path') {
      ctx.fillStyle = m.color;
      ctx.fill(new Path2D(m.d));
    } else {
      ctx.font = fontOf(m.size, m.weight);
      if ('fontStretch' in ctx) ctx.fontStretch = 'semi-condensed';
      ctx.fillStyle = m.color;
      ctx.textAlign = m.anchor === 'middle' ? 'center' : m.anchor;
      ctx.fillText(m.s, m.x, m.y);
    }
  }
  return new Promise((done, fail) => {
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The browser could not make the image'))), 'image/png');
  });
}
