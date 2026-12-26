import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBracket, isBye, slotEntrant } from '../js/bracket.js';
import { ROW, TEXT, layoutSheet, printPages } from '../js/layout.js';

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
