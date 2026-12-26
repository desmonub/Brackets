import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ENTRANTS, THIRD, byeEntrant, canPlayThird, createBracket, fromLink, isBye, isFinished, isReady,
  matchEntrants, matchPick, matchScore, matchesIn, migrateOld, pack, parseEntrants, pickWinner,
  placeAt, placings, playOrder, renameEntrant, roundProgress, runOf, seedOrder, setScore, setThird, setTitle, shuffled, slotEntrant,
  toLink, unpack, winner, withoutRepeats,
} from '../js/bracket.js';

const field = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);
const make = (n, more = {}) => createBracket({ names: field(n), ...more });

// A small repeatable random source, so a failure can be run again.
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function open(b) {
  const list = [];
  b.picks.forEach((round, r) => round.forEach((pick, m) => {
    if (pick === null && !isBye(b, r, m) && isReady(b, r, m)) list.push([r, m]);
  }));
  return list;
}

function playOut(b, roll) {
  let played = 0;
  for (;;) {
    const list = open(b);
    if (!list.length) break;
    const [r, m] = list[Math.floor(roll() * list.length)];
    b = setScore(b, r, m, 0, String(Math.floor(roll() * 21)));
    b = setScore(b, r, m, 1, String(Math.floor(roll() * 21)));
    b = pickWinner(b, r, m, roll() < 0.5 ? 0 : 1).bracket;
    played += 1;
  }
  return { b, played };
}

// The rules any state has to obey, however it was reached.
function sound(b) {
  b.picks.forEach((round, r) => round.forEach((pick, m) => {
    if (pick !== null) assert.ok(isReady(b, r, m) && !isBye(b, r, m), `result without two players at ${r}.${m}`);
  }));
  for (const key of Object.keys(b.scores)) {
    const [r, m] = key === THIRD ? [THIRD] : key.split('.').map(Number);
    assert.ok(isReady(b, r, m), `score without two players at ${key}`);
  }
  if (b.thirdPick !== null) assert.ok(b.third && isReady(b, THIRD));
}

for (let n = 2; n <= MAX_ENTRANTS; n += 1) {
  test(`${n} entrants: draw, byes and a full tournament`, () => {
    let b = make(n);
    const size = 2 ** Math.ceil(Math.log2(n));

    // Everyone is in the first round exactly once.
    const first = Array.from({ length: size }, (_, i) => slotEntrant(b, 0, i));
    assert.deepEqual(first.filter((e) => e !== null).sort((x, y) => x - y), field(n).map((_, i) => i));

    // The right number of byes, all to the top seeds, never two together.
    const byes = [];
    for (let m = 0; m < matchesIn(b, 0); m += 1) {
      const pair = matchEntrants(b, 0, m);
      assert.ok(pair.some((e) => e !== null), 'an empty first-round match');
      if (isBye(b, 0, m)) byes.push(byeEntrant(b, m));
    }
    assert.deepEqual(byes.sort((x, y) => x - y), Array.from({ length: size - n }, (_, i) => i));

    // Only the first round has byes, and byes are already standing in round 2.
    byes.forEach((e) => assert.equal(runOf(b, e).length, 2));
    const count = b.picks.reduce((sum, _, r) => sum + roundProgress(b, r).total, 0);
    assert.equal(count, n - 1);

    // Playing it out takes n - 1 matches and leaves nobody stuck.
    const done = playOut(b, dice(n));
    assert.equal(done.played, n - 1);
    b = done.b;
    sound(b);
    assert.notEqual(winner(b), null);
    assert.ok(runOf(b, winner(b)).every((x) => x.bye || x.won));
    // Everybody else lost exactly once.
    for (let e = 0; e < n; e += 1) {
      const losses = runOf(b, e).filter((x) => x.won === false).length;
      assert.equal(losses, e === winner(b) ? 0 : 1);
    }
  });

  test(`${n} entrants: favourites meet as late as they can`, () => {
    let b = make(n);
    while (open(b).length) {
      const [r, m] = open(b)[0];
      const [x, y] = matchEntrants(b, r, m);
      b = pickWinner(b, r, m, x < y ? 0 : 1).bracket;
    }
    assert.equal(winner(b), 0);
    for (let r = 0; r < b.picks.length; r += 1) {
      const left = [];
      for (let i = 0; i < 2 ** (b.picks.length - r); i += 1) left.push(slotEntrant(b, r, i));
      const alive = left.filter((e) => e !== null).sort((p, q) => p - q);
      assert.deepEqual(alive, alive.map((_, i) => i), `round ${r + 1} should hold the top seeds`);
    }
  });

  test(`${n} entrants: changing and taking back results`, () => {
    const roll = dice(n * 7919);
    let b = make(n, { third: true });
    for (let i = 0; i < 150; i += 1) {
      const all = [];
      b.picks.forEach((round, r) => round.forEach((_, m) => { if (isReady(b, r, m) && !isBye(b, r, m)) all.push([r, m]); }));
      if (b.third && isReady(b, THIRD)) all.push([THIRD, 0]);
      const [r, m] = all[Math.floor(roll() * all.length)];
      const side = roll() < 0.5 ? 0 : 1;
      const before = JSON.stringify(b);
      const was = matchPick(b, r, m);
      const { bracket: next } = pickWinner(b, r, m, side);
      assert.equal(JSON.stringify(b), before, 'the old bracket was changed in place');
      assert.equal(matchPick(next, r, m), was === side ? null : side);
      if (r !== THIRD) {
        const through = slotEntrant(next, r + 1, m);
        assert.equal(through, was === side ? null : matchEntrants(next, r, m)[side]);
      }
      sound(next);
      b = roll() < 0.3 && isReady(next, r, m) ? setScore(next, r, m, side, '9') : next;
    }
  });

  test(`${n} entrants: a link brings back the same bracket`, () => {
    const names = field(n).map((x, i) => (i % 3 ? x : `${x} Łukasz "Ω" <b>&amp; 東京 🏓`));
    let b = createBracket({ title: 'Größte & <i>beste</i> 100%', names, seeded: n % 2 === 0, third: true });
    assert.deepEqual(fromLink(toLink(b)), b, 'before the first match');
    b = playOut(b, dice(n + 5)).b;
    if (canPlayThird(n)) {
      b = pickWinner(b, THIRD, 0, 1).bracket;
      b = setScore(b, THIRD, 0, 1, '3');
    }
    const code = toLink(b);
    assert.match(code, /^[\w-]+$/);
    assert.deepEqual(fromLink(code), b, 'after the last');
  });
}

test('seeding for eight matches the usual printed draw', () => {
  assert.deepEqual(seedOrder(2), [1, 2]);
  assert.deepEqual(seedOrder(4), [1, 4, 3, 2]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 6, 3, 7, 2]);
});

test('every first-round pair adds up to the size plus one', () => {
  for (const size of [2, 4, 8, 16, 32, 64, 128]) {
    const order = seedOrder(size);
    assert.equal(new Set(order).size, size);
    for (let i = 0; i < size; i += 2) assert.equal(order[i] + order[i + 1], size + 1);
  }
});

test('1 and 129 names are refused, and so is a blank one', () => {
  assert.throws(() => make(1), RangeError);
  assert.throws(() => make(129), RangeError);
  assert.throws(() => createBracket({ names: ['A', '  '] }), RangeError);
});

test('changing an early winner clears everything that hung on it, and only that', () => {
  let b = make(8, { third: true });
  for (const [r, m] of [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [1, 1], [2, 0]]) b = pickWinner(b, r, m, 0).bracket;
  b = setScore(b, 1, 0, 0, '2');
  b = setScore(b, 1, 1, 0, '3');
  b = setScore(b, 0, 0, 0, '11');
  b = pickWinner(b, THIRD, 0, 0).bracket;
  const { bracket: after, cleared } = pickWinner(b, 0, 0, 1);
  assert.equal(cleared, 3); // semi-final, final, third place
  assert.equal(winner(after), null);
  assert.deepEqual(after.picks, [[1, 0, 0, 0], [null, 0], [null]]);
  assert.equal(after.thirdPick, null);
  assert.deepEqual(after.scores, { '1.1': ['3', ''], '0.0': ['11', ''] });
});

test('a later match won by the other side is cleared too: it had a different opponent', () => {
  let b = make(4);
  b = pickWinner(b, 0, 0, 0).bracket;
  b = pickWinner(b, 0, 1, 0).bracket;
  b = pickWinner(b, 1, 0, 1).bracket;
  const { bracket: after, cleared } = pickWinner(b, 0, 0, 1);
  assert.equal(cleared, 1);
  assert.equal(after.picks[1][0], null);
});

test('clicking a match with one player, or a bye, does nothing', () => {
  const b = make(5);
  const bye = [0, 1, 2, 3].find((m) => isBye(b, 0, m));
  assert.equal(pickWinner(b, 0, bye, 0).bracket, b);
  assert.equal(pickWinner(b, 2, 0, 0).bracket, b);
  assert.equal(setScore(b, 2, 0, 0, '4'), b);
});

test('third place is between the losing semi-finalists', () => {
  let b = make(4, { third: true });
  b = pickWinner(b, 0, 0, 0).bracket;
  assert.equal(isReady(b, THIRD), false);
  b = pickWinner(b, 0, 1, 1).bracket;
  const [x, y] = matchEntrants(b, THIRD);
  assert.deepEqual([x, y], [matchEntrants(b, 0, 0)[1], matchEntrants(b, 0, 1)[0]]);
  b = pickWinner(b, THIRD, 0, 1).bracket;
  assert.equal(b.thirdPick, 1);
  assert.equal(pickWinner(b, 1, 0, 0).bracket.thirdPick, 1, 'the final does not touch it');
  assert.equal(setThird(b, false).thirdPick, null);
  assert.equal(make(3, { third: true }).third, false);
});

// Each place as "3 name", with an = for a shared one.
const table = (b) => placings(b).map((p) => `${p.place}${p.joint ? '=' : ''} ${b.names[p.entrant]}`);
const win = (b, ...list) => list.reduce((x, [r, m, side]) => pickWinner(x, r, m, side).bracket, b);

test('places without a third place match: the losing semi-finalists share third', () => {
  // The draw of four is P1 P4, P3 P2.
  let b = make(4);
  assert.deepEqual(table(b), []);
  b = win(b, [0, 0, 0]);
  assert.deepEqual(table(b), ['3= P4'], 'out of the final, so third whatever comes next');
  b = win(b, [0, 1, 1]);
  assert.deepEqual(table(b), ['3= P4', '3= P3']);
  b = win(b, [1, 0, 1]);
  assert.deepEqual(table(b), ['1 P2', '2 P1', '3= P4', '3= P3']);
  assert.ok(isFinished(b));
  assert.deepEqual([0, 1, 2, 3].map((i) => placeAt(b, 0, i)), [null, 3, 3, null]);
  assert.deepEqual([0, 1].map((i) => placeAt(b, 1, i)), [2, null]);
});

test('places with a third place match: its winner is third, its loser fourth', () => {
  let b = win(make(4, { third: true }), [0, 0, 0], [0, 1, 1]);
  assert.deepEqual(table(b), [], 'nobody is third before it is played');
  const finalFirst = win(b, [1, 0, 0]);
  assert.deepEqual(table(finalFirst), ['1 P1', '2 P2']);
  assert.equal(isFinished(finalFirst), false, 'third place is still open');
  b = win(b, [THIRD, 0, 1]);
  assert.deepEqual(table(b), ['3 P3', '4 P4'], 'decided before the final');
  b = win(b, [1, 0, 0]);
  assert.deepEqual(table(b), ['1 P1', '2 P2', '3 P3', '4 P4']);
  assert.ok(isFinished(b));
  assert.deepEqual([placeAt(b, THIRD, 0), placeAt(b, THIRD, 1)], [null, 3]);
  assert.ok([0, 1, 2, 3].every((i) => placeAt(b, 0, i) === null), 'not on the semi-finals as well');
  // Leaving the match out again falls back to a shared third.
  assert.deepEqual(table(setThird(b, false)), ['1 P1', '2 P2', '3= P4', '3= P3']);
  assert.equal(isFinished(setThird(setThird(b, false), true)), false);
});

test('places among two and three', () => {
  const two = win(make(2), [0, 0, 1]);
  assert.deepEqual(table(two), ['1 P2', '2 P1']);
  assert.ok(isFinished(two));
  let three = make(3);
  const [m] = [0, 1].filter((x) => !isBye(three, 0, x));
  three = win(three, [0, m, 0]);
  assert.deepEqual(table(three), ['3 P2'], 'alone in third');
  assert.deepEqual(table(win(three, [1, 0, 0])), ['1 P1', '2 P3', '3 P2']);
});

test('places for every size, and the drawing agrees with the list', () => {
  for (let n = 2; n <= MAX_ENTRANTS; n += 1) {
    for (const third of [false, true]) {
      let { b } = playOut(make(n, { third }), dice(n));
      if (b.third) b = win(b, [THIRD, 0, n % 2]);
      assert.ok(isFinished(b));
      const list = placings(b);
      assert.equal(new Set(list.map((p) => p.entrant)).size, list.length, 'nobody twice');
      assert.deepEqual(list.map((p) => p.place), n === 2 ? [1, 2] : n === 3 ? [1, 2, 3] : third ? [1, 2, 3, 4] : [1, 2, 3, 3]);
      const drawn = [];
      const see = (r, i, e) => { if (placeAt(b, r, i) !== null) drawn.push(`${placeAt(b, r, i)} ${e}`); };
      for (let r = 0; r < b.picks.length; r += 1) for (let i = 0; i < matchesIn(b, r) * 2; i += 1) see(r, i, slotEntrant(b, r, i));
      if (b.third) matchEntrants(b, THIRD).forEach((e, i) => see(THIRD, i, e));
      assert.deepEqual(drawn.sort(), list.filter((p) => p.place === 2 || p.place === 3).map((p) => `${p.place} ${p.entrant}`).sort());
    }
  }
});

test('the third place match is played before the final', () => {
  assert.deepEqual(playOrder(make(8, { third: true })), [0, 1, THIRD, 2]);
  assert.deepEqual(playOrder(make(4, { third: true })), [0, THIRD, 1]);
  assert.deepEqual(playOrder(make(8)), [0, 1, 2]);
  assert.deepEqual(playOrder(make(2, { third: true })), [0]);
  const b = win(make(4, { third: true }), [0, 0, 0], [0, 1, 1]);
  assert.deepEqual(roundProgress(b, THIRD), { total: 1, played: 0 });
  assert.deepEqual(roundProgress(win(b, [THIRD, 0, 0]), THIRD), { total: 1, played: 1 });
  assert.deepEqual(roundProgress(make(4), THIRD), { total: 0, played: 0 });
});

test('a changed semi-final takes back the third place match with its scores', () => {
  let b = win(make(8, { third: true }), [0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0], [1, 0, 0], [1, 1, 0], [THIRD, 0, 0]);
  b = setScore(b, THIRD, 0, 0, '3');
  for (const side of [0, 1]) { // taken back, or given to the other
    const { bracket: next, cleared } = pickWinner(b, 1, 0, side);
    assert.equal(cleared, 1, 'and it is counted, so that the page says so');
    assert.equal(next.thirdPick, null);
    assert.equal(next.scores[THIRD], undefined);
    assert.deepEqual(table(next), []);
  }
  // A new result in the final leaves it alone.
  const final = pickWinner(win(b, [2, 0, 0]), 2, 0, 1);
  assert.equal(final.cleared, 0);
  assert.equal(final.bracket.thirdPick, 0);
  assert.deepEqual(final.bracket.scores[THIRD], ['3', '']);
});

test('links made before places were marked still open, and come out the same', () => {
  // Copied from the page as it was.
  const withMatch = 'WzEsIk9sZCBjdXAiLDMsIkFublxuQm9iXG5DeVxuRGVlXG5FdmUiLCItMS0tMDAxIiwwLFtbIjAuMSIsIiIsIjExIl0sWyJ0aGlyZCIsIjMiLCIiXV1d';
  const b = fromLink(withMatch);
  assert.equal(b.title, 'Old cup');
  assert.deepEqual(b.picks, [[null, 1, null, null], [0, 0], [1]]);
  assert.equal(b.thirdPick, 0);
  assert.deepEqual(b.scores, { 0.1: ['', '11'], third: ['3', ''] });
  assert.equal(toLink(b), withMatch);
  assert.equal(placings(b).length, 4);
  const without = 'WzEsIiIsMSwiQW5uXG5Cb2JcbkN5XG5EZWUiLCIwMTAiXQ';
  assert.equal(toLink(fromLink(without)), without);
  assert.deepEqual(table(fromLink(without)), ['1 Ann', '2 Bob', '3= Dee', '3= Cy']);
});

test('a rename keeps every result', () => {
  let b = playOut(make(13), dice(1)).b;
  const who = winner(b);
  const next = renameEntrant(b, who, '  New   name ');
  assert.equal(next.names[winner(next)], 'New name');
  assert.deepEqual(next.picks, b.picks);
  assert.equal(renameEntrant(b, who, '   '), b);
  assert.equal(setTitle(b, ' Cup\n2 ').title, 'Cup 2');
});

test('pasted lists', () => {
  assert.deepEqual(parseEntrants(' Ann \r\n\r\n\tBob\n').names, ['Ann', 'Bob']);
  assert.deepEqual(parseEntrants('Ann, Bob; Cy').names, ['Ann', 'Bob', 'Cy']);
  assert.deepEqual(parseEntrants('Smith, Ann\nJones, Bob').names, ['Smith, Ann', 'Jones, Bob']);
  assert.deepEqual(parseEntrants('1. Ann\n2. Bob').names, ['Ann', 'Bob']);
  assert.deepEqual(parseEntrants('- Ann\n- Bob').names, ['Ann', 'Bob']);
  assert.deepEqual(parseEntrants('1. FC Köln\nBayern').names, ['1. FC Köln', 'Bayern']);
  assert.deepEqual(parseEntrants('').names, []);
  assert.equal(Array.from(parseEntrants('🏓'.repeat(200)).names[0]).length, 60);
});

test('repeated names are told apart, or thinned out on request', () => {
  const { names, repeated } = parseEntrants('Sam\nsam\nSam (2)\nSam');
  assert.equal(new Set(names.map((x) => x.toLowerCase())).size, 4);
  assert.equal(names[0], 'Sam');
  assert.equal(names[2], 'Sam (2)');
  assert.equal(repeated.length, 2);
  assert.equal(withoutRepeats('Sam\nsam\nAnn\nSam (2)\nSam'), 'Sam\nAnn\nSam (2)');
});

test('a shuffle keeps everyone, repeats for the same number, and spreads evenly', () => {
  const names = field(8);
  assert.deepEqual(shuffled(names, 5), shuffled(names, 5));
  assert.deepEqual([...shuffled(names, 5)].sort(), [...names].sort());
  const firsts = Object.fromEntries(names.map((x) => [x, 0]));
  for (let i = 0; i < 8000; i += 1) firsts[shuffled(names, i * 104729)[0]] += 1;
  for (const c of Object.values(firsts)) assert.ok(c > 800 && c < 1200, `first place ${c} times in 8000`);
});

test('damaged or made-up links never throw', () => {
  const good = toLink(playOut(make(16), dice(3)).b);
  for (let i = 0; i < good.length; i += 7) assert.doesNotThrow(() => fromLink(good.slice(0, i)));
  const forge = (data) => fromLink(btoa(JSON.stringify(data)));
  assert.equal(fromLink('%%%'), null);
  assert.equal(forge([2, '', 0, 'A\nB']), null);
  assert.equal(forge([1, '', 0, 'A']), null);
  assert.equal(forge([1, '', 0, field(129).join('\n')]), null);
  assert.equal(forge({ a: 1 }), null);
  // A final without semi-finals, a score nobody played for, a bogus round.
  const b = forge([1, 'x', 2, 'A\nB\nC\nD', '--1', 1, [['1.0', '3', '1'], ['9.0', '1', '2'], ['__proto__', 1, 2], 7]]);
  assert.deepEqual(b.picks, [[null, null], [null]]);
  assert.equal(b.thirdPick, null);
  assert.deepEqual(b.scores, {});
  sound(b);
});

test('a full 128 bracket still fits in a link', () => {
  const names = Array.from({ length: 128 }, (_, i) => `Firstname Surname ${i + 1}`);
  const b = playOut(createBracket({ title: 'Everyone', names }), dice(9)).b;
  assert.ok(toLink(b).length < 8000, `${toLink(b).length} characters`);
});

test('brackets saved by the old version', () => {
  const m = (p1, p2, w = null) => ({ p1, p2, winner: w });
  const four = {
    playersText: 'A\nB\nC\nD',
    bracketState: [[m('C', 'A', 'A'), m('D', 'B', 'D')], [m('A', 'D', 'D')]],
  };
  const moved = migrateOld(JSON.stringify(four)).bracket;
  assert.deepEqual([0, 1].map((x) => matchEntrants(moved, 0, x).map((e) => moved.names[e])), [['C', 'A'], ['D', 'B']]);
  assert.equal(moved.names[winner(moved)], 'D');
  sound(moved);

  // Five names had a hole in the draw: keep the names, drop the draw.
  const five = { playersText: 'A\nB\nC\nD\nE', bracketState: [[m('A', 'B', 'A'), m('C', 'D'), m('E', null), m(null, null)], [m('A', null), m(null, null)], [m(null, null)]] };
  assert.deepEqual(migrateOld(JSON.stringify(five)), { names: ['A', 'B', 'C', 'D', 'E'], bracket: null });

  assert.deepEqual(migrateOld('{"playersText":"","bracketState":null}'), null);
  for (const junk of ['', 'null', '7', '[]', '{"bracketState":[null]}', '{"bracketState":[[1,2],[{}]],"playersText":3}', '{"bracketState":{"0":1}}']) {
    assert.doesNotThrow(() => migrateOld(junk));
  }
});

test('the saved form survives storage', () => {
  const b = playOut(make(9, { third: true }), dice(2)).b;
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(b)))), b);
});
