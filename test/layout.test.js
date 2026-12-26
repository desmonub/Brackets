import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THIRD, createBracket, isBye, isReady, matchesIn, pickWinner, placings, setThird, slotEntrant, winner } from '../js/bracket.js';
import { MARK, ROW, TAB, TEXT, fitSize, layoutSheet, printPages, sheetInk } from '../js/layout.js';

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

test('the third place match stands in the column of the final, clear of everything', () => {
  for (let n = 4; n <= 128; n += 1) {
    const b = make(n);
    for (const split of [false, true]) {
      const l = layoutSheet(b, { split });
      const t = l.third;
      const column = l.twoSided ? l.winner : l.cols.find((c) => c.r === b.picks.length - 1);
      assert.deepEqual([t.x, t.w], [column.x, column.w], 'the same edges as the column');
      assert.equal(t.y2 - t.y1, ROW);
      const over = l.slots.filter((s) => s.x < t.x + t.w && s.x + s.w > t.x).map((s) => s.y);
      const semis = l.twoSided ? [l.winner.y] : l.slots.filter((s) => s.r === b.picks.length - 2).map((s) => s.y);
      assert.ok(t.labelY - 14 > Math.max(...over, ...semis), 'heading and names below the lines that end here');
    }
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

function played(n, third) {
  let b = setThird(make(n), third);
  for (let r = 0; r < b.picks.length; r += 1) {
    for (let m = 0; m < matchesIn(b, r); m += 1) if (isReady(b, r, m) && !isBye(b, r, m)) b = pickWinner(b, r, m, (n + r + m) % 2).bracket;
  }
  return b.third ? pickWinner(b, THIRD, 0, n % 2).bracket : b;
}

test('second and third have a tab each, on their own line and off the route', () => {
  for (let n = 2; n <= 128; n += 1) {
    for (const third of [false, true]) {
      const b = played(n, third);
      for (const split of [false, true]) {
        const l = layoutSheet(b, { split });
        const ink = sheetInk(b, l, { route: winner(b) });
        assert.equal(ink.second.length, 1);
        assert.equal(ink.third.length, n === 2 ? 0 : n === 3 || b.third ? 1 : 2);
        const lines = [...l.slots, ...(l.third ? [{ ...l.third, y: l.third.y1 }, { ...l.third, y: l.third.y2 }] : [])];
        for (const [x1, y1, x2, y2] of [...ink.second, ...ink.third]) {
          assert.deepEqual([x2 - x1, y2 - y1], [TAB, MARK]);
          assert.ok(lines.some((s) => s.y === y2 && (s.mirror ? s.x + s.w === x2 : s.x === x1)), 'at the start of a line');
          for (const [a1, b1, a2, b2] of ink.mark) assert.ok(a2 <= x1 || a1 >= x2 || b2 <= y1 || b1 >= y2, 'clear of the marker');
        }
      }
      // Under the marker the tab goes, or it would cut into the route.
      const [, second] = placings(b);
      assert.equal(sheetInk(b, layoutSheet(b), { route: second.entrant }).second.length, 0);
    }
  }
});

test('no tab before a place is decided', () => {
  const b = make(8);
  const ink = sheetInk(b, layoutSheet(b));
  assert.deepEqual([ink.second, ink.third], [[], []]);
});

test('a route that stops still has its upright to the join', () => {
  const b = played(8, false);
  const l = layoutSheet(b);
  const [, second] = placings(b);
  const s = l.slots.find((x) => x.r === 2 && slotEntrant(b, 2, x.i) === second.entrant);
  const ink = sheetInk(b, l, { route: second.entrant });
  const [top, bottom] = [Math.min(s.y, s.joinY), Math.max(s.y, s.joinY)];
  assert.ok(ink.line.some(([x1, y1, , y2]) => x1 === s.x + s.w && y2 - y1 > bottom - top - MARK - 2 && y1 >= top - 1 && y2 <= bottom));
});

test('type gets smaller until it fits, down to a limit', () => {
  const wide = (size) => size * 10;
  assert.equal(fitSize(wide, 15, 12, 200), 15);
  assert.equal(fitSize(wide, 15, 12, 135), 13);
  assert.equal(fitSize(wide, 15, 12, 10), 12);
});
