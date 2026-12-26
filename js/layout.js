// Where every line of the sheet goes. Units are pixels at 100 % zoom; the page,
// the printout and the saved image all draw from the same numbers.
//
// The sheet is the paper kind: a name sits on a line, the two lines of a match
// are joined on the right, and the winner's line carries on from the join.

import { THIRD, isBye, roundName, slotEntrant, slotsIn } from './bracket.js';

export const ROW = 34; // from one name to the other in a match
export const GAP = 14; // extra air between two matches
export const TEXT = 28; // height of the name standing on its line
const TOP = 12;

// opts.colW   width of one round
// opts.split  draw half the field from each side, meeting in the middle
// opts.part   { round, slot }: only the branch that ends in that slot
// opts.from   leave out the rounds before this one
export function layoutSheet(b, { colW = 190, split = false, part = null, from = 0 } = {}) {
  const rounds = b.picks.length;
  const endRound = part ? part.round : rounds;
  const endSlot = part ? part.slot : 0;
  const twoSided = split && !part && rounds - from >= 2;
  const midW = Math.round(colW * 1.4);

  const slots = [];
  const cols = [];

  // One branch of the tree, laid out from the top down. Entrants with a bye
  // take one row, not two, so no space is spent on people who are not there.
  const branch = (round, slot) => {
    const span = 2 ** (round - from);
    const ys = new Map();
    let y = TOP + TEXT;
    let rowEnds = y;
    for (let i = slot * span; i < (slot + 1) * span; i += 1) {
      if (from === 0 && round > 0 && isBye(b, 0, i >> 1)) {
        if (i % 2 === 1) continue;
        ys.set(`0.${i}`, y);
        ys.set(`0.${i + 1}`, y);
        rowEnds = y;
        y += ROW + GAP;
        continue;
      }
      ys.set(`${from}.${i}`, y);
      rowEnds = y;
      y += i % 2 === 0 && span > 1 ? ROW : ROW + GAP;
    }
    for (let r = from + 1; r <= round; r += 1) {
      const size = 2 ** (round - r);
      for (let i = slot * size; i < (slot + 1) * size; i += 1) {
        ys.set(`${r}.${i}`, (ys.get(`${r - 1}.${2 * i}`) + ys.get(`${r - 1}.${2 * i + 1}`)) / 2);
      }
    }
    return { ys, root: ys.get(`${round}.${slot}`), bottom: rowEnds };
  };

  const place = (tree, dy, round, slot, xOf, mirror) => {
    for (let r = from; r <= round; r += 1) {
      const size = 2 ** (round - r);
      for (let i = slot * size; i < (slot + 1) * size; i += 1) {
        const m = i >> 1;
        const bye = r < rounds && isBye(b, r, m);
        if (bye && slotEntrant(b, r, i) === null) continue;
        const y = tree.ys.get(`${r}.${i}`) + dy;
        const up = tree.ys.get(`${r + 1}.${m}`);
        slots.push({ r, i, m, side: i % 2, x: xOf(r), y, w: colW, mirror, bye, joinY: up === undefined || r === round ? null : up + dy });
      }
    }
  };

  let height;
  let width;
  let winner = null;

  if (twoSided) {
    const last = rounds - 1;
    const left = branch(last, 0);
    const right = branch(last, 1);
    const rootY = Math.max(left.root, right.root);
    place(left, rootY - left.root, last, 0, (r) => (r - from) * colW, false);
    const midX = (rounds - from) * colW;
    place(right, rootY - right.root, last, 1, (r) => midX + midW + (last - r) * colW, true);
    winner = { x: midX, y: rootY, w: midW, centred: true };
    width = midX * 2 + midW;
    height = Math.max(left.bottom + rootY - left.root, right.bottom + rootY - right.root);
    for (let r = from; r <= last; r += 1) cols.push({ r, x: (r - from) * colW, w: colW, mirror: false });
    cols.push({ r: rounds, x: midX, w: midW, centred: true });
    for (let r = last; r >= from; r -= 1) cols.push({ r, x: midX + midW + (last - r) * colW, w: colW, mirror: true });
  } else {
    const tree = branch(endRound, endSlot);
    const whole = endRound === rounds;
    place(tree, 0, endRound, endSlot, (r) => (r - from) * colW, false);
    height = tree.bottom;
    for (let r = from; r <= endRound; r += 1) {
      cols.push({ r, x: (r - from) * colW, w: r === rounds ? midW : colW, mirror: false });
    }
    width = (endRound - from) * colW + (whole ? midW : colW);
    if (whole) {
      slots.pop(); // the last line is the winner's, drawn on its own
      winner = { x: (rounds - from) * colW, y: tree.root, w: midW, centred: false };
    }
  }

  let third = null;
  if (winner && b.third) {
    const y = winner.y + ROW * 2.6;
    third = { r: THIRD, x: winner.x + (winner.centred ? 0 : 12), w: winner.w - 12 - (winner.centred ? 0 : 12), y1: y + TEXT, y2: y + TEXT + ROW, labelY: y - 4 };
    height = Math.max(height, third.y2);
  }

  return {
    width,
    height: height + TOP,
    colW,
    twoSided,
    slots,
    cols: cols.map((c) => ({ ...c, label: roundName(c.r, rounds) })),
    winner,
    third,
  };
}

// Pages for the printer. One landscape page holds 32 names before the type gets
// too small to read on a wall, so a larger draw is cut into sections of sixteen
// lines, with one more page for the rounds after that.
export function printPages(b, colW) {
  const n = b.names.length;
  const rounds = b.picks.length;
  if (n <= 16) return [{ label: '', layout: layoutSheet(b, { colW }) }];
  if (n <= 32) return [{ label: '', layout: layoutSheet(b, { colW, split: true }) }];
  const cut = 4;
  const parts = slotsIn(b, cut);
  const pages = [];
  for (let slot = 0; slot < parts; slot += 1) {
    pages.push({ label: `Section ${slot + 1} of ${parts}`, layout: layoutSheet(b, { colW, part: { round: cut, slot } }) });
  }
  pages.push({ label: 'Last rounds', layout: layoutSheet(b, { colW, from: cut }) });
  return pages;
}
