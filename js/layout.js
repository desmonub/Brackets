// Where every line of the sheet goes. Units are pixels at 100 % zoom; the page,
// the printout and the saved image all draw from the same numbers.
//
// The sheet is the paper kind: a name sits on a line, the two lines of a match
// are joined on the right, and the winner's line carries on from the join.

import { THIRD, isBye, matchEntrants, matchPick, placeAt, roundName, slotEntrant, slotsIn, winner } from './bracket.js';

export const ROW = 34; // from one name to the other in a match
export const GAP = 14; // extra air between two matches
export const TEXT = 28; // height of the name standing on its line
export const MARK = 26; // height of the marker over a name
export const TAB = 38; // width of the tab with a place in it, at the start of a line
export const NAME = 15; // size of a name
export const CROWN = MARK + ROW / 2; // the winner is written larger; this lines up with the marker of a two-name final
export const FIRST = 34; // room for "1st" in front of the winner
const STRIP = 7; // and its width where it runs from one round to the next
const TOP = 12;
const LABEL = 24; // height of the heading over the third place match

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
    // It is played alongside the final, so it stands in the final's column under
    // the lower semi-final. From two sides that column is the middle one.
    const above = twoSided ? winner.y + LABEL : slots.reduce((y, s) => (s.r === rounds - 2 ? Math.max(y, s.y) : y), 0);
    const y = above + GAP + LABEL;
    const col = twoSided ? winner : { x: winner.x - colW, w: colW };
    third = { r: THIRD, x: col.x, w: col.w, y1: y + TEXT, y2: y + TEXT + ROW, labelY: y - 6, centred: twoSided };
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

// The lines and the marker, as boxes [left, top, right, bottom], for whoever
// draws them. Everything hangs off the same edge: a line stands on its y, the
// upright of a match starts where the next column starts, and the marker's sides
// are the lines' sides. So corners close, and the route is one shape.
//
// opts.route  the entrant whose route gets the marker
// opts.zoom   scale of the drawing
// opts.step   size of one screen pixel, so that no edge falls between two
// opts.under  keep the lines the marker covers, for while it is being drawn.
//             Otherwise they are left out: on paper they would show at its edge.
//
// Second and third get a solid tab where their line starts, as `second` and
// `third`. Under the marker they get none, because the marker is that already,
// and a tab would cut into the route.
export function sheetInk(b, layout, { route = null, zoom = 1, step = 0, under = false } = {}) {
  const snap = (v) => (step ? Math.round(v / step) * step : v);
  const at = (v) => snap(v * zoom);
  const thin = Math.max(step, snap(Math.max(1, zoom)));
  const thick = Math.max(thin + step, snap(Math.max(2, 2.7 * zoom)));
  const strip = Math.max(thick + step, at(STRIP));

  const ink = { line: [], won: [], second: [], third: [], mark: [], marked: [] };
  const box = (list, x1, y1, x2, y2) => list.push([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);

  const slot = ({ x, w, y, joinY, mirror = false }, entrant, won, { rises = false, armWon = won, meets = 0, place = null } = {}) => {
    const [from, to] = mirror ? [at(x + w), at(x)] : [at(x), at(x + w)];
    const dir = mirror ? -1 : 1;
    const base = at(y);
    const join = joinY === null || joinY === y ? null : at(joinY);
    const line = won ? thick : thin;
    const arm = armWon ? thick : thin;
    const onRoute = entrant !== null && entrant === route;
    if (under || !onRoute) {
      box(won ? ink.won : ink.line, from, base - line, to + dir * (join === null ? thin : arm), base);
      if (join !== null && join < base) box(armWon ? ink.won : ink.line, to, meets ? join : join - thin, to + dir * arm, base);
      else if (join !== null && at(joinY - meets) > base) box(armWon ? ink.won : ink.line, to, base - thin, to + dir * arm, at(joinY - meets));
    }

    if (!onRoute) {
      if (place !== null) box(place === 2 ? ink.second : ink.third, from, at(y - MARK), at(mirror ? x + w - TAB : x + TAB), base);
      return;
    }
    // Where the route stops, the printed upright still has to reach the join.
    if (!under && !armWon && join !== null) {
      if (join < base) box(ink.line, to, join - thin, to + dir * thin, at(y - MARK));
      else box(ink.line, to, base, to + dir * thin, join);
    }
    const goesOn = armWon && join !== null;
    const edge = to + dir * (goesOn ? strip : thin);
    box(ink.mark, from, at(y - MARK), edge, base);
    if (goesOn) box(ink.mark, to, base, edge, join);
    // The route's own line keeps to the underside of the marker all the way.
    const climbs = goesOn && join < base;
    box(ink.marked, rises ? from + dir * (strip - thick) : from, base - line, climbs ? edge : to + dir * (goesOn ? thick : thin), base);
    if (climbs) box(ink.marked, edge - dir * thick, join - thin, edge, base);
    else if (goesOn) box(ink.marked, to, base - thick, to + dir * thick, join);
  };

  // Did the one standing here come up from the lower half of the match before?
  const first = layout.cols[0].r;
  const rose = (r, i) => r > first && !isBye(b, r - 1, i) && matchPick(b, r - 1, i) === 1;
  // How high the marker stands where this arm meets it, if it does.
  const marks = (r, i) => (under || route === null || slotEntrant(b, r, i) !== route ? 0 : r === b.picks.length ? CROWN : MARK);
  for (const s of layout.slots) {
    const pick = s.r < b.picks.length ? matchPick(b, s.r, s.m) : null;
    slot(s, slotEntrant(b, s.r, s.i), pick !== null && pick === s.side, { rises: rose(s.r, s.i), meets: marks(s.r + 1, s.m), place: placeAt(b, s.r, s.i) });
  }
  const w = layout.winner;
  if (w) {
    const who = winner(b);
    const [x1, x2, y] = [at(w.x), at(w.x + w.w), at(w.y)];
    const onRoute = who !== null && who === route;
    if (under || !onRoute) box(who === null ? ink.line : ink.won, x1, y - (who === null ? thin : thick), x2, y);
    if (onRoute) {
      box(ink.marked, x1 + (!w.centred && rose(b.picks.length, 0) ? strip - thick : 0), y - thick, x2, y);
      box(ink.mark, x1, at(w.y - CROWN), x2, y);
    }
  }
  const t = layout.third;
  if (t) {
    const pair = matchEntrants(b, THIRD);
    [t.y1, t.y2].forEach((y, side) => slot({ x: t.x, w: t.w, y, joinY: (t.y1 + t.y2) / 2 }, pair[side], b.thirdPick === side, { armWon: false, place: placeAt(b, THIRD, side) }));
  }
  return ink;
}

// The largest size, going down by one, at which a text still fits.
// `widthAt` measures it; this file knows nothing about type.
export function fitSize(widthAt, size, least, max) {
  while (size > least && widthAt(size) > max) size -= 1;
  return size;
}

// One path for all of them, filled in one go, so there is no seam where two meet.
export const pathOf = (boxes) => boxes.map(([x1, y1, x2, y2]) => `M${x1} ${y1}H${x2}V${y2}H${x1}Z`).join('');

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
