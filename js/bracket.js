// The bracket itself: no DOM, no storage, nothing but data in and data out.
//
// A bracket keeps the names, which side won each match, and the scores.
// Who stands in which slot is always worked out from those, never stored,
// so a rename shows up everywhere and a stale name cannot get stuck.
//
//   round r has 2^(rounds - r) slots; slots 2m and 2m + 1 meet in match m,
//   and the winner stands in slot m of round r + 1.

export const MIN_ENTRANTS = 2;
export const MAX_ENTRANTS = 128;
export const MAX_NAME = 60;
export const MAX_SCORE = 6;
export const MAX_TITLE = 80;
export const THIRD = 'third';

// ---------- the entrants list ----------

const clean = (value, max) =>
  Array.from(String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, max)
    .join('')
    .trim();

export const cleanName = (value) => clean(value, MAX_NAME);
export const cleanTitle = (value) => clean(value, MAX_TITLE);
export const cleanScore = (value) => clean(value, MAX_SCORE);

// Pasted text to a list of names. Blank lines go. A list that is numbered or
// bulleted on every line loses its numbering; "1. FC Köln" on its own does not.
function readNames(text) {
  const trim = (list) => list.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let lines = trim(String(text ?? '').split(/\r\n|\r|\n/));
  if (lines.length === 1 && /[,;]/.test(lines[0])) lines = trim(lines[0].split(/[,;]/));
  if (lines.length > 1) {
    const numbered = lines.every((l, i) => new RegExp(`^${i + 1}[.)]\\s+\\S`).test(l));
    const bulleted = lines.every((l) => /^[-*•]\s+\S/.test(l));
    if (numbered || bulleted) lines = lines.map((l) => l.replace(/^\S+\s+/, ''));
  }
  return lines.map(cleanName).filter(Boolean);
}

const sameName = (s) => s.toLocaleLowerCase();

// A repeated name is kept, because two people can both be called Sam, and gets
// a number so the two can be told apart.
export function parseEntrants(text) {
  const raw = readNames(text);
  const taken = new Set(raw.map(sameName));
  const seen = new Set();
  const repeated = [];
  const names = raw.map((name) => {
    let pick = name;
    if (seen.has(sameName(name))) {
      repeated.push(name);
      const stem = Array.from(name).slice(0, MAX_NAME - 6).join('').trim();
      for (let n = 2; seen.has(sameName(pick)) || taken.has(sameName(pick)); n += 1) pick = `${stem} (${n})`;
    }
    seen.add(sameName(pick));
    return pick;
  });
  return { names, repeated };
}

// The same list with each name once.
export function withoutRepeats(text) {
  const seen = new Set();
  return readNames(text)
    .filter((n) => !seen.has(sameName(n)) && seen.add(sameName(n)))
    .join('\n');
}

// A shuffle that depends only on the number passed in, so the draw shown while
// setting up is exactly the draw that starts. Sorting by a hash of the name,
// not by position, keeps the others where they are while a new name is typed.
export function shuffled(names, seed) {
  const rank = (s) => {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  };
  return names
    .map((name, i) => ({ name, i, k: rank(name) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.name);
}

// ---------- shape ----------

export const roundCount = (n) => Math.ceil(Math.log2(n));
export const slotsIn = (b, r) => 2 ** (roundCount(b.names.length) - r);
export const matchesIn = (b, r) => slotsIn(b, r) / 2;

// Standard seeding: 1 and 2 can only meet in the final, 1 to 4 only from the
// semi-finals, and so on. [1,2] -> [1,4,2,3] -> [1,8,4,5,2,7,3,6] ...
export function seedOrder(size) {
  let order = [1, 2];
  while (order.length < size) {
    const sum = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, sum - seed]);
  }
  // The usual printed sheet has the second seed on the bottom line.
  const half = size / 2;
  if (size > 2) order = [...order.slice(0, half), ...order.slice(half).reverse()];
  return order;
}

const orders = new Map();
function drawFor(n) {
  if (!orders.has(n)) {
    // Every seed above n is a bye. They always sit opposite the top seeds, and
    // since n is more than half the size, two byes can never meet.
    orders.set(n, seedOrder(2 ** roundCount(n)).map((seed) => (seed <= n ? seed - 1 : null)));
  }
  return orders.get(n);
}

export function createBracket({ title = '', names, seeded = true, third = false }) {
  const list = (names ?? []).map(cleanName);
  if (list.length < MIN_ENTRANTS || list.length > MAX_ENTRANTS || list.some((n) => !n)) {
    throw new RangeError(`A bracket needs ${MIN_ENTRANTS} to ${MAX_ENTRANTS} names`);
  }
  const rounds = roundCount(list.length);
  const picks = [];
  for (let r = 0; r < rounds; r += 1) picks.push(new Array(2 ** (rounds - r - 1)).fill(null));
  return {
    title: cleanTitle(title),
    names: list,
    seeded: Boolean(seeded),
    third: Boolean(third) && canPlayThird(list.length),
    picks,
    thirdPick: null,
    scores: {},
  };
}

// With three entrants one semi-final is a bye, so third place is already known.
export const canPlayThird = (n) => n >= 4;

// The rounds in the order they are played. The third place match comes before
// the final, as on the day.
export function playOrder(b) {
  const order = b.picks.map((_, r) => r);
  if (b.third) order.splice(-1, 0, THIRD);
  return order;
}

export function roundName(r, rounds) {
  if (r === THIRD) return 'Third place';
  const left = rounds - r;
  if (left === 0) return 'Winner';
  if (left === 1) return 'Final';
  if (left === 2) return 'Semi-finals';
  if (left === 3) return 'Quarter-finals';
  return `Round ${r + 1}`;
}

// ---------- reading it ----------

// Entrant index standing in a slot, or null when nobody is there yet.
export function slotEntrant(b, r, i) {
  if (r === 0) return drawFor(b.names.length)[i];
  const m = i;
  if (r === 1) {
    const bye = byeEntrant(b, m);
    if (bye !== null) return bye;
  }
  const side = b.picks[r - 1][m];
  return side === null ? null : slotEntrant(b, r - 1, 2 * m + side);
}

// The entrant who goes straight through first-round match m, or null.
export function byeEntrant(b, m) {
  const draw = drawFor(b.names.length);
  if (draw[2 * m] === null) return draw[2 * m + 1];
  if (draw[2 * m + 1] === null) return draw[2 * m];
  return null;
}

export const isBye = (b, r, m) => r === 0 && byeEntrant(b, m) !== null;

export function matchEntrants(b, r, m) {
  if (r === THIRD) {
    const semis = b.picks.length - 2;
    return [0, 1].map((s) => {
      const side = b.picks[semis][s];
      return side === null ? null : slotEntrant(b, semis, 2 * s + (1 - side));
    });
  }
  return [slotEntrant(b, r, 2 * m), slotEntrant(b, r, 2 * m + 1)];
}

export const matchPick = (b, r, m) => (r === THIRD ? b.thirdPick : b.picks[r][m]);

export function isReady(b, r, m) {
  const [x, y] = matchEntrants(b, r, m);
  return x !== null && y !== null;
}

const scoreKey = (r, m) => (r === THIRD ? THIRD : `${r}.${m}`);
export const matchScore = (b, r, m) => b.scores[scoreKey(r, m)] ?? ['', ''];

export const winner = (b) => slotEntrant(b, b.picks.length, 0);

export function roundProgress(b, r) {
  if (r === THIRD) return { total: b.third ? 1 : 0, played: b.thirdPick === null ? 0 : 1 };
  let total = 0;
  let played = 0;
  b.picks[r].forEach((pick, m) => {
    if (isBye(b, r, m)) return;
    total += 1;
    if (pick !== null) played += 1;
  });
  return { total, played };
}

// Everything played, the third place match too when there is one.
export const isFinished = (b) => winner(b) !== null && (!b.third || b.thirdPick !== null);

// Who came where, as far as it is settled: [{ place, entrant, joint }].
// With a third place match its winner is third and its loser fourth. Without
// one the two losing semi-finalists share third. Among three entrants only one
// semi-final is played, so its loser is third alone.
export function placings(b) {
  const last = b.picks.length - 1;
  const list = [];
  const add = (place, entrant, joint = false) => list.push({ place, entrant, joint });
  const final = b.picks[last][0];
  if (final !== null) {
    const pair = matchEntrants(b, last, 0);
    add(1, pair[final]);
    add(2, pair[1 - final]);
  }
  if (b.third) {
    if (b.thirdPick !== null) {
      const pair = matchEntrants(b, THIRD);
      add(3, pair[b.thirdPick]);
      add(4, pair[1 - b.thirdPick]);
    }
  } else if (last > 0) {
    b.picks[last - 1].forEach((pick, m) => {
      if (pick !== null) add(3, matchEntrants(b, last - 1, m)[1 - pick], canPlayThird(b.names.length));
    });
  }
  return list;
}

// The place that belongs on one name in the drawing: 2 for the losing finalist,
// 3 for whoever is third, null for everybody else. First has a line of its own.
export function placeAt(b, r, i) {
  const last = b.picks.length - 1;
  if (r === THIRD) return b.thirdPick === i ? 3 : null;
  if (r !== last && (r !== last - 1 || b.third)) return null;
  const pick = b.picks[r][i >> 1];
  if (pick === null || pick === i % 2) return null;
  return r === last ? 2 : 3;
}

export const ordinal = (place) => ['', '1st', '2nd', '3rd', '4th'][place];

// What to write where a third place player is still missing.
export const loserOf = (side) => `Loser of semi-final ${side + 1}`;

// Every match one entrant has been part of, in order.
export function runOf(b, entrant) {
  const run = [];
  for (let r = 0; r < b.picks.length; r += 1) {
    for (let m = 0; m < b.picks[r].length; m += 1) {
      const pair = matchEntrants(b, r, m);
      const side = pair.indexOf(entrant);
      if (side === -1) continue;
      run.push({
        round: r,
        match: m,
        side,
        bye: isBye(b, r, m),
        opponent: pair[1 - side],
        won: b.picks[r][m] === null ? null : b.picks[r][m] === side,
        score: [matchScore(b, r, m)[side], matchScore(b, r, m)[1 - side]],
      });
    }
  }
  return run;
}

export function hasResults(b) {
  return b.thirdPick !== null || b.picks.some((round) => round.some((p) => p !== null)) || Object.keys(b.scores).length > 0;
}

// ---------- changing it ----------

const copy = (b) => ({
  ...b,
  names: [...b.names],
  picks: b.picks.map((round) => [...round]),
  scores: Object.fromEntries(Object.entries(b.scores).map(([k, v]) => [k, [...v]])),
});

// Picking a winner. Picking the same side again takes the result back.
// Whatever was decided later with the old winner in it is wiped, scores too:
// that match had a different player in it. `cleared` counts those results.
export function pickWinner(b, r, m, side) {
  if (!isReady(b, r, m) || (r !== THIRD && isBye(b, r, m))) return { bracket: b, cleared: 0 };
  const next = copy(b);
  if (r === THIRD) {
    next.thirdPick = b.thirdPick === side ? null : side;
    return { bracket: next, cleared: 0 };
  }
  next.picks[r][m] = b.picks[r][m] === side ? null : side;

  let cleared = 0;
  const wipe = (round, match) => {
    delete next.scores[scoreKey(round, match)];
    if (round === THIRD ? next.thirdPick === null : next.picks[round][match] === null) return false;
    if (round === THIRD) next.thirdPick = null;
    else next.picks[round][match] = null;
    cleared += 1;
    return true;
  };

  const semis = b.picks.length - 2;
  const changed = b.picks[r][m] !== null;
  if (changed) {
    let round = r;
    let match = m;
    for (;;) {
      if (round === semis) wipe(THIRD);
      round += 1;
      match >>= 1;
      if (round >= next.picks.length) break;
      if (!wipe(round, match)) break;
    }
  }
  return { bracket: next, cleared };
}

export function setScore(b, r, m, side, value) {
  if (!isReady(b, r, m)) return b;
  const next = copy(b);
  const key = scoreKey(r, m);
  const score = [...matchScore(b, r, m)];
  score[side] = cleanScore(value);
  if (score[0] || score[1]) next.scores[key] = score;
  else delete next.scores[key];
  return next;
}

export function renameEntrant(b, entrant, value) {
  const name = cleanName(value);
  if (!name || name === b.names[entrant]) return b;
  const next = copy(b);
  next.names[entrant] = name;
  return next;
}

export const setTitle = (b, title) => ({ ...b, title: cleanTitle(title) });

export function setThird(b, on) {
  const third = Boolean(on) && canPlayThird(b.names.length);
  if (third === b.third) return b;
  const next = copy(b);
  next.third = third;
  if (!third) {
    next.thirdPick = null;
    delete next.scores[THIRD];
  }
  return next;
}

// ---------- in and out ----------

// The plain form used for saving and for links. Short on purpose: a full
// 128-name bracket has to fit in a URL.
export function pack(b) {
  const picks = b.picks.map((round) => round.map((p) => (p === null ? '-' : p)).join('')).join('');
  const scores = Object.entries(b.scores).map(([k, [x, y]]) => [k, x, y]);
  const out = [1, b.title, (b.seeded ? 1 : 0) + (b.third ? 2 : 0), b.names.join('\n'), picks];
  if (b.thirdPick !== null || scores.length) out.push(b.thirdPick, scores);
  return out;
}

// The other way round, trusting nothing. Results that could not have happened
// are dropped, and null comes back when there is no bracket in there at all.
export function unpack(data) {
  if (!Array.isArray(data) || data[0] !== 1) return null;
  const [, title, flags, list, picks = '', thirdPick = null, scores = []] = data;
  if (typeof list !== 'string' || typeof picks !== 'string') return null;
  const names = list.split('\n').map(cleanName);
  let b;
  try {
    b = createBracket({ title, names, seeded: Boolean(flags & 1), third: Boolean(flags & 2) });
  } catch {
    return null;
  }
  let at = 0;
  for (let r = 0; r < b.picks.length; r += 1) {
    for (let m = 0; m < b.picks[r].length; m += 1) {
      const c = picks[at];
      at += 1;
      if ((c === '0' || c === '1') && !isBye(b, r, m) && isReady(b, r, m)) b.picks[r][m] = Number(c);
    }
  }
  if (b.third && (thirdPick === 0 || thirdPick === 1) && isReady(b, THIRD)) b.thirdPick = thirdPick;
  if (Array.isArray(scores)) {
    for (const entry of scores) {
      if (!Array.isArray(entry)) continue;
      const [key, x, y] = entry;
      let r;
      let m;
      if (key === THIRD) {
        if (!b.third) continue;
        r = THIRD;
      } else {
        const hit = /^(\d)\.(\d{1,2})$/.exec(key);
        if (!hit) continue;
        r = Number(hit[1]);
        m = Number(hit[2]);
        if (!(m < (b.picks[r]?.length ?? 0)) || isBye(b, r, m)) continue;
      }
      if (!isReady(b, r, m)) continue;
      const pair = [cleanScore(x), cleanScore(y)];
      if (pair[0] || pair[1]) b.scores[scoreKey(r, m)] = pair;
    }
  }
  return b;
}

export function toLink(b) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(b)));
  let s = '';
  for (const byte of bytes) s += String.fromCharCode(byte);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromLink(code) {
  try {
    const s = atob(String(code).replace(/-/g, '+').replace(/_/g, '/'));
    return unpack(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))));
  } catch {
    return null;
  }
}

// Brackets saved by the first version of this page, under the localStorage key
// "tournament_bracket_v3": { playersText, bracketState: [[{p1, p2, winner}]] }.
// A full one (2, 4, 8 ... names, nobody missing) comes across with its results.
// Anything else had its byes in the wrong places, so only the names are kept.
export const OLD_KEY = 'tournament_bracket_v3';

export function migrateOld(raw) {
  let old;
  try {
    old = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!old || typeof old !== 'object') return null;
  const state = Array.isArray(old.bracketState) ? old.bracketState : null;
  const text = typeof old.playersText === 'string' ? old.playersText : '';
  const first = Array.isArray(state?.[0]) ? state[0] : [];
  const drawn = first.flatMap((x) => [x?.p1, x?.p2]).map((n) => (typeof n === 'string' ? cleanName(n) : ''));
  const n = drawn.length;
  const whole = n >= MIN_ENTRANTS && n <= MAX_ENTRANTS && Number.isInteger(Math.log2(n)) && drawn.every(Boolean);
  const shaped = whole && state.length === Math.log2(n) && state.every((round, r) => Array.isArray(round) && round.length === n / 2 ** (r + 1));
  if (!shaped) {
    const { names } = parseEntrants(text || drawn.filter(Boolean).join('\n'));
    return names.length ? { names: names.slice(0, MAX_ENTRANTS), bracket: null } : null;
  }
  // Put the names in the order that makes standard seeding rebuild their draw.
  const names = new Array(n);
  drawFor(n).forEach((entrant, slot) => { names[entrant] = drawn[slot]; });
  let bracket = createBracket({ names, seeded: false });
  state.forEach((round, r) => round.forEach((match, m) => {
    if (typeof match?.winner !== 'string' || !isReady(bracket, r, m)) return;
    const side = matchEntrants(bracket, r, m).findIndex((e) => bracket.names[e] === cleanName(match.winner));
    if (side !== -1) bracket = pickWinner(bracket, r, m, side).bracket;
  }));
  return { names, bracket };
}
