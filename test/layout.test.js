import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBracket, isBye, isReady, matchesIn, pickWinner, slotEntrant, winner } from '../js/bracket.js';
import { ROW, TEXT, layoutSheet, printPages, sheetInk } from '../js/layout.js';

const make = (n) => createBracket({ names: Array.from({ length: n }, (_, i) => `P${i + 1}`), third: true });

function check(b, l) {
  // No two names on top of each other, everything inside the sheet.
  const byColumn = new Map();
  for (const s of l.slots) {
    assert.ok(s.x >= 0 && s.x + s.w <= l.width && s.y - TEXT >= 0 && s.y <= l.height, 'inside the sheet');
    byColumn.set(s.x, [...(byColumn.get(s.x) ?? []), s.y]);
  }
  for (const ys of byColumn.values()) {
    ys.sort((x, y) => x - y);
    for (let i = 1; i < ys.length; i += 1) assert.ok(ys[i] - ys[i - 1] >= ROW - 0.001, 'room for each name');
  }
  if (l.third) assert.ok(l.third.y2 <= l.height && l.third.y1 - TEXT > l.winner.y);
}

test('names never overlap, from 2 to 128, on one side or two', () => {
  for (let n = 2; n <= 128; n += 1) {
    const b = make(n);
    for (const split of [false, true]) {
      const l = layoutSheet(b, { split });
      check(b, l);
      const shown = l.slots.filter((s) => s.r === 0).map((s) => slotEntrant(b, 0, s.i));
      assert.equal(shown.length, n, 'one line for each entrant');
      assert.ok(shown.every((e) => e !== null));
      const matches = l.slots.filter((s) => s.r > 0).length;
      assert.equal(matches, 2 ** b.picks.length - 2, 'every later slot once');
      if (l.twoSided) {
        const finalists = l.slots.filter((s) => s.r === b.picks.length - 1);
        assert.deepEqual(finalists.map((s) => s.y), [l.winner.y, l.winner.y], 'finalists face each other');
      }
      for (const s of l.slots) {
        if (s.r === 0 && isBye(b, 0, s.m)) assert.equal(s.joinY, s.y, 'a bye runs straight on');
      }
    }
  }
});

test('the printout has every first-round name once', () => {
  for (let n = 2; n <= 128; n += 1) {
    const b = make(n);
    const pages = printPages(b, 180);
    assert.equal(pages.length, n > 64 ? 9 : n > 32 ? 5 : 1);
    const names = pages.flatMap((p) => p.layout.slots.filter((s) => s.r === 0).map((s) => slotEntrant(b, 0, s.i)));
    assert.equal(new Set(names).size, n);
    assert.equal(names.length, n);
    pages.forEach((p) => check(b, p.layout));
  }
});

// Corners of the shape that a set of boxes makes together. A notch adds some.
function corners(boxes) {
  const cuts = (a, b) => [...new Set(boxes.flatMap((x) => [x[a], x[b]]))].sort((x, y) => x - y);
  const xs = cuts(0, 2);
  const ys = cuts(1, 3);
  const full = (i, j) => boxes.some(([x1, y1, x2, y2]) => x1 <= xs[i] && x2 > xs[i] && xs[i + 1] <= x2 && y1 <= ys[j] && y2 >= ys[j + 1]);
  let n = 0;
  for (let i = 0; i < xs.length; i += 1) {
    for (let j = 0; j < ys.length; j += 1) {
      const at = [full(i - 1, j - 1), full(i, j - 1), full(i - 1, j), full(i, j)];
      const sum = at.filter(Boolean).length;
      if (sum % 2) n += 1;
      else if (sum === 2 && at[0] === at[3]) n += 2;
    }
  }
  return n;
}

test('the marked route is one shape with square corners, on whole pixels', () => {
  for (let n = 3; n <= 64; n += 1) {
    let b = make(n);
    for (let r = 0; r < b.picks.length; r += 1) {
      for (let m = 0; m < matchesIn(b, r); m += 1) {
        if (isReady(b, r, m) && !isBye(b, r, m)) b = pickWinner(b, r, m, (n * 7 + r * 3 + m) % 2).bracket;
      }
    }
    const route = winner(b);
    for (const split of [false, true]) {
      const l = layoutSheet(b, { split });
      const bends = l.slots.filter((s) => slotEntrant(b, s.r, s.i) === route && s.joinY !== null && s.joinY !== s.y).length;
      for (const [zoom, step] of [[1, 0], [0.61, 1], [1.27, 0.8], [1.93, 1 / 1.5], [2.4, 0.5]]) {
        const ink = sheetInk(b, l, { route, zoom, step });
        assert.equal(corners(ink.mark), 4 + 4 * bends + (l.twoSided ? 2 : 0), `${n} names at ${zoom}`);
        if (!step) continue;
        for (const v of Object.values(ink).flat(2)) assert.ok(Math.abs(v / step - Math.round(v / step)) < 1e-6, 'on a pixel');
      }
    }
  }
});
