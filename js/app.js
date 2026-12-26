// The page: setting up a draw, the sheet, the round by round list, and
// everything around them. The rules of the bracket live in bracket.js.

import {
  MAX_ENTRANTS, MIN_ENTRANTS, THIRD,
  byeEntrant, canPlayThird, createBracket, fromLink, hasResults, isBye, isFinished, isReady,
  loserOf, matchEntrants, matchPick, matchScore, matchesIn, ordinal, parseEntrants, pickWinner,
  placeAt, placings, playOrder, renameEntrant, roundName, roundProgress, runOf, setScore, setThird,
  setTitle, shuffled, slotEntrant, toLink, winner, withoutRepeats,
} from './bracket.js';
import { CROWN, FIRST, NAME, TAB, TEXT, fitSize, layoutSheet, pathOf, sheetInk } from './layout.js';
import { sheetImage, svgPages, textWidth } from './draw.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
};
const svgEl = (tag, props, ...kids) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
};
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const em = (px) => `${px / 16}em`;

const stage = $('stage');
const narrow = matchMedia('(max-width: 700px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- state ----------

let bracket = null; // the one being played, or null while setting up
let bracketId = null;
let past = [];
let future = [];

let draftSeed = Math.floor(Math.random() * 1e9);
let preview = null; // { bracket, ghostFrom } while setting up

let viewChoice = null; // 'sheet' or 'rounds' once someone picks
let splitChoice = null;
let zoom = 1;
let zoomMode = 'auto'; // 'auto' picks a readable size, 'fit' shows it all, 'free' is by hand
let presenting = false;
let round = 0; // the open tab in the rounds view: a round, THIRD, or the winner's

let sides = new Map(); // key -> the elements of one name on screen
let current = null; // key of the name that holds the keyboard focus
let marked = null; // entrant whose route is highlighted
let layout = null;
let sheet = null;
let ink = null; // the drawn lines of the sheet, by layer

const shown = () => bracket ?? preview?.bracket ?? null;
const view = () => (bracket && !presenting ? viewChoice ?? (narrow.matches ? 'rounds' : 'sheet') : 'sheet');

// ---------- small things ----------

let toastTimer;
function toast(text, action) {
  const box = $('toast');
  clearTimeout(toastTimer);
  box.replaceChildren(el('span', {}, text));
  if (action) {
    const btn = el('button', { type: 'button', class: 'link' }, action.label);
    btn.addEventListener('click', () => { hideToast(); action.run(); });
    box.append(btn);
  }
  box.classList.add('on');
  toastTimer = setTimeout(hideToast, action ? 9000 : 4000);
}
function hideToast() {
  $('toast').classList.remove('on');
  $('toast').replaceChildren();
}

// ---------- setting up ----------

const EXAMPLE = ['Maya', 'Jonas', 'Priya', 'Leo', 'Sofia', 'Kenji', 'Amara', 'Tom'];

function readSetup() {
  const { names, repeated } = parseEntrants($('list').value);
  const random = $('setup').elements.draw.value === 'random';
  return {
    names: random ? shuffled(names, draftSeed) : names,
    typed: names,
    repeated,
    random,
    third: $('third').checked,
  };
}

function drawGutter() {
  // Numbers count names, not lines, so a blank line does not shift the seeds.
  let n = 0;
  const lines = $('list').value.split('\n');
  const text = lines.map((l) => (l.trim() ? String((n += 1)) : '')).join('\n');
  $('gutter').textContent = n ? text : '1\n2\n3';
  $('gutter').scrollTop = $('list').scrollTop;
}

function updateSetup() {
  const s = readSetup();
  const n = s.names.length;
  drawGutter();

  $('example').hidden = $('list').value.trim() !== '';
  $('reshuffle').hidden = !s.random || n < 3;
  $('third').disabled = n > 0 && !canPlayThird(n);
  $('third-help').textContent = n > 0 && !canPlayThird(n)
    ? 'Needs at least 4 names'
    : 'Otherwise the losing semi-finalists share it';

  const note = $('list-note');
  note.replaceChildren();
  note.classList.remove('bad');
  if (n > MAX_ENTRANTS) {
    note.classList.add('bad');
    note.textContent = `That is ${n} names and the limit is ${MAX_ENTRANTS}. Take out ${n - MAX_ENTRANTS}.`;
  } else if (s.repeated.length) {
    const what = s.repeated.length === 1 ? `${s.repeated[0]} is in the list twice, so one got a number.` : `${s.repeated.length} repeated names got a number.`;
    const btn = el('button', { type: 'button', class: 'link' }, 'Keep one of each');
    btn.addEventListener('click', () => {
      $('list').value = withoutRepeats($('list').value);
      updateSetup();
      $('list').focus();
    });
    note.append(`${what} `, btn);
  }

  const ok = n >= MIN_ENTRANTS && n <= MAX_ENTRANTS;
  if (ok) {
    preview = { bracket: createBracket({ title: $('title').value, names: s.names, seeded: !s.random, third: s.third }), ghostFrom: n };
    const { rounds, matches, byes } = facts(preview.bracket);
    const parts = [`${plural(n, 'entrant')}, ${plural(matches, 'match', 'matches')}, ${plural(rounds, 'round')}.`];
    if (byes.length) {
      const list = byes.slice(0, 3).map((e) => preview.bracket.names[e]).join(', ');
      parts.push(`${plural(byes.length, 'bye')}: ${list}${byes.length > 3 ? ` and ${byes.length - 3} more` : ''}.`);
    }
    $('summary').textContent = parts.join(' ');
  } else if (n < MIN_ENTRANTS) {
    // An empty sheet of eight shows what is coming better than words would.
    const names = [...s.names, ...Array.from({ length: 8 - n }, (_, i) => `Name ${n + i + 1}`)];
    preview = { bracket: createBracket({ names, third: false }), ghostFrom: n };
    $('summary').textContent = n === 1 ? 'Add one more name to start.' : '';
  } else {
    $('summary').textContent = '';
  }
  $('start').disabled = !ok;
  store.saveDraft({ title: $('title').value, text: $('list').value, random: s.random, third: s.third, seed: draftSeed });
  render();
}

function facts(b) {
  const byes = [];
  let matches = b.names.length - 1 + (b.third ? 1 : 0);
  for (let m = 0; m < matchesIn(b, 0); m += 1) {
    const e = byeEntrant(b, m);
    if (e !== null) byes.push(e);
  }
  return { rounds: b.picks.length, matches, byes: byes.sort((x, y) => x - y) };
}

function openSetup(draft) {
  bracket = null;
  bracketId = null;
  past = [];
  future = [];
  closeNames(false);
  $('title').value = draft?.title ?? '';
  $('list').value = draft?.text ?? '';
  $('setup').elements.draw.value = draft?.random ? 'random' : 'seeded';
  $('third').checked = Boolean(draft?.third);
  if (Number.isFinite(draft?.seed)) draftSeed = draft.seed;
  updateSetup();
}

function start() {
  const s = readSetup();
  if (s.names.length < MIN_ENTRANTS || s.names.length > MAX_ENTRANTS) return;
  open(createBracket({ title: $('title').value, names: s.names, seeded: !s.random, third: s.third }), null);
  store.clearDraft();
  stage.focus({ preventScroll: true });
}

// ---------- the bracket in play ----------

function open(b, id) {
  bracket = b;
  preview = null;
  past = [];
  future = [];
  current = null;
  marked = null;
  zoomMode = 'auto';
  splitChoice = null;
  layout = null;
  round = firstOpenRound(b);
  $('title').value = b.title;
  if (id && store.openBracket(id)) bracketId = id;
  else save(null);
  render();
}

function firstOpenRound(b) {
  const open = playOrder(b).find((r) => {
    const { total, played } = roundProgress(b, r);
    return played < total;
  });
  return open ?? b.picks.length;
}

let warned = false;
function save(id = bracketId) {
  const res = store.saveBracket(id, bracket);
  bracketId = res.id;
  if (!res.saved && !warned) {
    warned = true;
    toast('This browser is not letting the page save. Copy a share link to keep your bracket.');
  }
}

function commit(next) {
  if (next === bracket) return;
  past.push(bracket);
  if (past.length > 200) past.shift();
  future = [];
  bracket = next;
  save();
  render();
}

function step(from, to) {
  if (!from.length) return;
  to.push(bracket);
  bracket = from.pop();
  $('title').value = bracket.title;
  save();
  render();
}
const undo = () => step(past, future);
const redo = () => step(future, past);

function choose(key, pointer) {
  const s = sides.get(key);
  if (!bracket || !s) return;
  const { r, m, side } = s;
  if (r !== THIRD && isBye(bracket, r, m)) {
    toast(`${bracket.names[slotEntrant(bracket, r, s.i)]} has a bye and is already in round 2.`);
    return;
  }
  if (!isReady(bracket, r, m)) {
    const [a, b] = matchEntrants(bracket, r, m);
    if (a !== null || b !== null) toast('This match is still waiting for its other player.');
    return;
  }
  const had = winner(bracket);
  const { bracket: next, cleared } = pickWinner(bracket, r, m, side);
  commit(next);
  const now = winner(next);
  if (now !== null && had === null && pointer) sweep();
  if (cleared) toast(`${plural(cleared, 'later result')} taken back too.`, { label: 'Undo', run: undo });
  else if (now !== null && had === null && !isFinished(next) && !thirdInSight()) toast('The third place match is still to play.', { label: 'Go there', run: goToThird });
}

// In the rounds view the button under the final leads there.
function thirdInSight() {
  if (view() === 'rounds') return true;
  const box = sides.get(keyOf(THIRD, 1)).box.getBoundingClientRect();
  const area = stage.getBoundingClientRect();
  return box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom;
}

function goToThird() {
  if (view() === 'rounds') openRound(THIRD, { focus: true });
  else jumpTo(THIRD);
}

// Only the button on the menu asks for this, so a lost result has to be said.
function toggleThird() {
  const lost = bracket.thirdPick !== null;
  commit(setThird(bracket, !bracket.third));
  if (lost) toast('The third place result is taken back too.', { label: 'Undo', run: undo });
}

// ---------- one name on the sheet ----------

const keyOf = (r, i) => `${r}.${i}`;

function makeSide(r, m, side) {
  const i = r === THIRD ? side : 2 * m + side;
  const key = keyOf(r, i);
  const seed = el('span', { class: 'seed', 'aria-hidden': 'true' });
  const label = el('span', { class: 'who', dir: 'auto' });
  const btn = el('button', { type: 'button', class: 'name', tabIndex: -1 }, seed, ' ', label);
  const score = el('input', { type: 'text', class: 'score', inputmode: 'numeric', maxlength: '6', autocomplete: 'off', placeholder: '–', tabIndex: -1 });
  const place = el('span', { class: 'place', 'aria-hidden': 'true' });
  const box = el('div', { class: 'side', 'data-key': key }, btn, place, score);
  const s = { key, r, m, i, side, box, btn, place, seed, label, score, entrant: undefined };
  sides.set(key, s);
  return s;
}

function entrantAt(b, s) {
  return s.r === THIRD ? matchEntrants(b, THIRD)[s.side] : slotEntrant(b, s.r, s.i);
}

// Who could still turn up in an empty slot, when that is a short answer.
function waitingFor(b, s) {
  if (s.r === THIRD) return loserOf(s.side);
  if (s.r === 0) return '';
  const [x, y] = matchEntrants(b, s.r - 1, s.i);
  return x !== null && y !== null ? `${b.names[x]} or ${b.names[y]}` : 'To be decided';
}

// The place to show on a name. The rounds view has no line for the winner, so
// there it goes on the winner's side of the final.
function placeOn(b, s) {
  if (view() === 'rounds' && s.r === b.picks.length - 1 && matchPick(b, s.r, s.m) === s.side) return 1;
  return placeAt(b, s.r, s.i);
}
const PLACES = ['', 'first', 'second', 'third', 'fourth'];
const placeSpoken = (b, place) => `${place === 3 && !b.third && canPlayThird(b.names.length) ? 'joint ' : ''}${PLACES[place]} place`;

const appear = (node) => node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });

function paintSide(b, s) {
  const entrant = entrantAt(b, s);
  const ready = isReady(b, s.r, s.m);
  const bye = s.r !== THIRD && isBye(b, s.r, s.m);
  const pick = bye ? null : matchPick(b, s.r, s.m);
  const won = pick !== null && pick === s.side;
  const lost = pick !== null && pick !== s.side;
  const ghost = !bracket && preview && entrant !== null && entrant >= preview.ghostFrom;
  const name = entrant === null ? '' : b.names[entrant];
  const seeded = b.seeded && s.r === 0 && entrant !== null;

  if (s.entrant !== undefined && s.entrant !== entrant && entrant !== null && !calm.matches) {
    s.label.animate([{ opacity: 0, transform: 'translateX(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }
  s.entrant = entrant;
  s.box.classList.toggle('won', won);
  s.box.classList.toggle('lost', lost);
  s.box.classList.toggle('ghost', ghost);
  s.box.classList.toggle('empty', entrant === null);
  s.box.classList.toggle('bye', bye);
  s.seed.textContent = seeded ? String(entrant + 1) : '';
  s.seed.hidden = !seeded;
  const place = bye ? null : placeOn(b, s);
  if (s.placed === null && place !== null && !calm.matches) {
    appear(s.place);
    const tab = view() === 'sheet' ? ink[place === 2 ? 'second' : 'third'] : null;
    if (tab?.getAttribute('d') === '') appear(tab);
  }
  s.placed = place;
  s.box.classList.toggle('placed', place !== null);
  s.box.dataset.place = place ?? '';
  s.place.textContent = place === null ? '' : ordinal(place);
  // A sheet is mostly empty slots, so it only says who is coming where the lines do not.
  s.label.textContent = entrant === null ? (view() === 'rounds' || s.r === THIRD ? waitingFor(b, s) : '') : name;
  if (view() === 'sheet') {
    // The tab takes room from the name, which gets smaller before it is cut.
    const room = s.width - TAB - 10 - 43 - (seeded ? 23 : 0);
    const size = place === null ? NAME : fitSize((z) => textWidth(name, z, 600), NAME, 12, room);
    s.label.style.fontSize = size === NAME ? '' : `${size / NAME}em`;
  }
  s.btn.title = name;
  s.btn.setAttribute('aria-pressed', String(won));
  s.btn.setAttribute('aria-disabled', String(!ready));
  s.btn.setAttribute('aria-label', entrant === null ? `Empty. ${waitingFor(b, s)}` : `${seeded ? `${entrant + 1} ` : ''}${name}${bye ? ', bye to round 2' : ''}${place === null ? '' : `, ${placeSpoken(b, place)}`}`);

  const pair = matchScore(b, s.r, s.m);
  s.score.hidden = !ready || bye || !bracket;
  if (document.activeElement !== s.score || s.score.value === '') s.score.value = pair[s.side];
  s.score.setAttribute('aria-label', `Score for ${name}`);
}

function paintMark() {
  const b = shown();
  const who = marked ?? (b && bracket ? winner(b) : null);
  for (const s of sides.values()) {
    const on = who !== null && s.entrant === who && !s.box.classList.contains('ghost');
    s.box.classList.toggle('marked', on);
  }
  const w = stage.querySelector('.winner');
  if (w) w.classList.toggle('marked', who !== null && who === winner(b));
  if (view() === 'sheet') paintInk();
}

// Lines are drawn for this zoom and this screen, so every edge is a whole pixel.
function paintInk() {
  const b = shown();
  const who = bracket ? marked ?? winner(b) : null;
  const step = 1 / devicePixelRatio;
  const parts = sheetInk(b, layout, { route: who, zoom, step, under: sheet.classList.contains('sweep') });
  // Browsers stretch a drawing to the nearest whole pixel, so its size is one already.
  const svg = ink.line.ownerSVGElement;
  svg.style.width = `${Math.ceil((layout.width * zoom) / step) * step}px`;
  svg.style.height = `${Math.ceil((layout.height * zoom) / step) * step}px`;
  for (const [part, path] of Object.entries(ink)) path.setAttribute('d', pathOf(parts[part]));
}

function setCurrent(key) {
  if (current !== null) {
    const old = sides.get(current);
    if (old) { old.btn.tabIndex = -1; old.score.tabIndex = -1; }
  }
  current = key;
  const s = sides.get(key);
  if (s) { s.btn.tabIndex = 0; s.score.tabIndex = 0; }
}

// The Tab key should land on the next match to play, not on a finished one.
function pickCurrent() {
  if (!bracket) return;
  if (current !== null && sides.has(current)) return setCurrent(current);
  const list = [...sides.values()];
  const next = list.find((s) => isReady(bracket, s.r, s.m) && !(s.r !== THIRD && isBye(bracket, s.r, s.m)) && matchPick(bracket, s.r, s.m) === null);
  const any = next ?? list[0];
  if (any) setCurrent(any.key);
}

// ---------- the sheet ----------

function columnWidth(b) {
  let w = 0;
  for (const n of b.names) w = Math.max(w, textWidth(n, 15, 600));
  // The 22 is for the seed, or the better part of a place further on. In a draw
  // that opens with the semi-finals one line can carry both.
  const both = b.picks.length === 2 && b.seeded && !b.third ? TAB : 0;
  return Math.round(Math.min(250, Math.max(144 - both, w + 20 + 22 + 40)) + both);
}

const PADX = 28;
const HEADH = 40;
const PADB = 28;

function fitZoom(l, axis = 'both') {
  const x = (stage.clientWidth - 2) / (l.width + PADX * 2);
  const y = (stage.clientHeight - 2) / (l.height + HEADH + PADB);
  return axis === 'x' ? x : Math.min(x, y);
}

// One side or two: whichever gives larger names on this screen. If neither can
// show the whole draw at a readable size, one side, because then only one
// direction needs scrolling.
function chooseLayout(b, colW) {
  const one = layoutSheet(b, { colW });
  if (b.names.length < 5) return one;
  const two = layoutSheet(b, { colW, split: true });
  if (splitChoice !== null) return splitChoice ? two : one;
  // Zooming by hand, or opening the names beside the sheet, must not redraw it.
  if (bracket && layout && (zoomMode === 'free' || !$('names').hidden)) return layout.twoSided ? two : one;
  const a = fitZoom(one);
  const c = fitZoom(two);
  if (presenting || zoomMode === 'fit') return c > a ? two : one;
  return c > a && c >= 0.7 && a < 1.1 ? two : one;
}

function autoZoom(l) {
  const whole = fitZoom(l);
  if (presenting) return Math.min(whole, 3);
  // Four names on a large monitor should not turn into a poster.
  const largest = Math.min(2.4, Math.max(1.5, stage.clientHeight / 520));
  if (whole >= ($('names').hidden ? 0.7 : 0.5) || zoomMode === 'fit') return Math.min(whole, largest);
  if (!bracket) return Math.max(0.5, Math.min(1, fitZoom(l, 'x')));
  return Math.max(0.8, Math.min(1.15, fitZoom(l, 'x')));
}

function buildSheet(b) {
  sides = new Map();
  const colW = columnWidth(b);
  layout = chooseLayout(b, colW);
  sheet = el('div', { class: 'sheet' });
  sheet.style.width = em(layout.width + PADX * 2);
  sheet.style.height = em(layout.height + HEADH + PADB);

  const heads = el('div', { class: 'heads' });
  heads.style.height = em(HEADH);
  for (const c of layout.cols) {
    const h = el('div', { class: `head${c.centred ? ' centred' : ''}${c.mirror ? ' mirror' : ''}` }, c.label);
    h.style.left = em(c.x + PADX);
    h.style.width = em(c.w);
    h.dataset.round = c.r;
    heads.append(h);
  }
  const lines = el('div', { class: 'lines' });
  lines.style.left = em(PADX);
  lines.style.top = em(HEADH);

  const groups = new Map();
  const group = (r, m) => {
    const k = `${r}.${m}`;
    if (!groups.has(k)) {
      const text = r === THIRD ? 'Third place match' : `${roundName(r, b.picks.length)}, match ${m + 1}`;
      groups.set(k, el('div', { role: 'group', 'aria-label': text }));
      lines.append(groups.get(k));
    }
    return groups.get(k);
  };

  ink = Object.fromEntries(['line', 'won', 'second', 'third', 'mark', 'marked'].map((part) => [part, svgEl('path', { class: part })]));
  lines.append(svgEl('svg', { class: 'ink', 'aria-hidden': 'true' }, ink.line, ink.won, ink.second, ink.third, svgEl('g', { class: 'route' }, ink.mark, ink.marked)));

  const place = (s, x, y, w, mirror) => {
    s.box.style.left = em(x);
    s.box.style.top = em(y - TEXT);
    s.box.style.width = em(w);
    s.box.style.height = em(TEXT);
    s.box.classList.toggle('mirror', mirror);
  };
  // In the order of play, for the Tab key and for who listens to the page.
  const t = layout.third;
  const all = [...layout.slots, ...(t ? [t.y1, t.y2].map((y, side) => ({ ...t, y, m: 0, i: side, side })) : [])];
  const order = playOrder(b);
  for (const p of all.sort((x, y) => order.indexOf(x.r) - order.indexOf(y.r) || x.i - y.i)) {
    const s = makeSide(p.r, p.m, p.side);
    s.width = p.w;
    s.box.style.setProperty('--r', p.r);
    place(s, p.x, p.y, p.w, Boolean(p.mirror));
    group(p.r, p.m).append(s.box);
  }
  if (t) {
    const label = el('div', { class: `third-label${t.centred ? ' centred' : ''}`, 'aria-hidden': 'true' }, el('span', {}, 'Third place'));
    label.style.left = em(t.x);
    label.style.width = em(t.w);
    label.style.top = em(t.labelY - 16);
    lines.append(label);
  }
  const w = layout.winner;
  const champ = el('div', { class: `winner${w.centred ? ' centred' : ''}` }, el('span', { class: 'sr' }, 'First place: '), el('span', { class: 'first', 'aria-hidden': 'true' }), el('span', { class: 'who', dir: 'auto' }));
  champ.style.left = em(w.x);
  champ.style.top = em(w.y - CROWN);
  champ.style.width = em(w.w);
  champ.style.height = em(CROWN);
  champ.style.setProperty('--r', b.picks.length);
  lines.append(champ);

  sheet.append(heads, lines);
  if (!bracket) sheet.inert = true;
  stage.replaceChildren(sheet);
}

function paintSheet(b) {
  for (const s of sides.values()) paintSide(b, s);
  const champ = stage.querySelector('.winner');
  const who = bracket ? winner(b) : null;
  const label = champ.querySelector('.who');
  const name = who === null ? '' : b.names[who];
  champ.hidden = false;
  champ.classList.toggle('empty', who === null);
  label.textContent = name;
  label.title = name;
  // A long winner shrinks to fit the line before it gets cut.
  label.style.fontSize = em(fitSize((z) => textWidth(name, z, 600), 24, NAME, layout.winner.w - 24 - FIRST));
  champ.querySelector('.first').textContent = who === null ? '' : ordinal(1);
}

function applyZoom(z, { keep = true } = {}) {
  const next = Math.min(3, Math.max(0.15, z));
  const { clientWidth: w, clientHeight: h } = stage;
  const cx = (stage.scrollLeft + w / 2) / zoom;
  const cy = (stage.scrollTop + h / 2) / zoom;
  zoom = next;
  sheet.style.fontSize = `${16 * zoom}px`;
  paintInk();
  if (keep) stage.scrollTo({ left: cx * zoom - w / 2, top: cy * zoom - h / 2, behavior: 'instant' });
  $('zoom-now').textContent = `${Math.round(zoom * 100)}%`;
}

function zoomTo(z) {
  if (view() !== 'sheet' || !bracket) return;
  zoomMode = 'free';
  applyZoom(z);
}
function zoomFit() {
  if (view() !== 'sheet' || !bracket) return;
  zoomMode = 'fit';
  built = '';
  render();
}

function showSide(key, { focus = true } = {}) {
  const s = sides.get(key);
  if (!s) return;
  setCurrent(key);
  if (focus) s.btn.focus({ preventScroll: true });
  const box = s.box.getBoundingClientRect();
  const area = stage.getBoundingClientRect();
  stage.scrollBy({
    left: box.left + box.width / 2 - area.left - area.width / 2,
    top: box.top + box.height / 2 - area.top - area.height / 2,
    behavior: calm.matches ? 'instant' : 'smooth',
  });
}

function jumpTo(r) {
  const inRound = [...sides.values()].filter((s) => s.r === r);
  const next = inRound.find((s) => isReady(bracket, s.r, s.m) && !(r !== THIRD && isBye(bracket, r, s.m)) && matchPick(bracket, r, s.m) === null);
  const target = next ?? inRound[0];
  if (target) showSide(target.key);
}

// The pay-off: once the final is decided, the highlighter runs along the
// winner's route from the first round to the last.
function sweep() {
  if (calm.matches || view() !== 'sheet') return;
  const side = [...sides.values()].find((s) => s.box.matches('.marked'));
  sheet.classList.toggle('from-right', side.box.matches('.mirror'));
  sheet.style.setProperty('--columns', bracket.picks.length + 1.4); // the winner's is wider
  sheet.classList.add('sweep');
  paintInk();
  setTimeout(() => {
    if (!sheet) return;
    sheet.classList.remove('sweep');
    paintInk();
  }, 1600);
}

// ---------- round by round ----------

function buildRounds(b) {
  sides = new Map();
  sheet = null;
  layout = null;
  const rounds = b.picks.length;

  const tabs = $('tabs');
  const at = tabs.scrollLeft;
  tabs.replaceChildren(...[...playOrder(b), rounds].map((r) => {
    const btn = el('button', { type: 'button', 'data-round': String(r) }, el('span', {}, roundName(r, rounds)), el('small', {}));
    if (r === round) btn.setAttribute('aria-current', 'true');
    return btn;
  }));
  tabs.scrollLeft = at;
  tabs.querySelector('[aria-current]').scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });

  const page = el('div', { class: 'rounds' });
  if (round === rounds) {
    page.append(el('div', { class: 'finish' }));
  } else {
    const list = el('div', { class: 'matches' });
    const add = (r, m, title) => {
      const x = makeSide(r, m, 0);
      const y = makeSide(r, m, 1);
      x.box.append(el('i', { class: 'arm down' }));
      y.box.append(el('i', { class: 'arm up' }));
      list.append(el('div', { class: 'match', role: 'group', 'aria-label': title }, x.box, y.box));
    };
    const byes = [];
    if (round === THIRD) add(THIRD, 0, 'Third place match');
    else for (let m = 0; m < matchesIn(b, round); m += 1) {
      if (isBye(b, round, m)) byes.push(byeEntrant(b, m));
      else add(round, m, `${roundName(round, rounds)}, match ${m + 1}`);
    }
    page.append(list);
    if (byes.length) {
      page.append(el('p', { class: 'byes' }, el('b', {}, 'Straight to round 2: '), el('span', { class: 'bye-names' })));
      page.dataset.byes = byes.sort((x, y) => x - y).join(',');
    }
    page.append(el('button', { type: 'button', class: 'btn primary next', hidden: true }));
  }
  stage.replaceChildren(page);
}

function paintRounds(b) {
  const rounds = b.picks.length;
  for (const s of sides.values()) paintSide(b, s);
  for (const btn of $('tabs').children) {
    const r = roundOf(btn.dataset.round);
    const small = btn.querySelector('small');
    if (r !== rounds) {
      const { total, played } = roundProgress(b, r);
      small.textContent = `${played}/${total}`;
    } else {
      const who = winner(b);
      small.textContent = who === null ? '' : b.names[who];
      btn.disabled = who === null;
    }
  }
  const page = stage.querySelector('.rounds');
  const byes = page.querySelector('.bye-names');
  if (byes) byes.textContent = page.dataset.byes.split(',').map((e) => b.names[e]).join(', ');
  const next = page.querySelector('.next');
  if (next) {
    const { total, played } = roundProgress(b, round);
    next.hidden = played < total;
    const to = roundAfter(b, round);
    next.textContent = `Go to ${lower(roundName(to, rounds))}`;
    next.onclick = () => openRound(to, { focus: true });
  }
  const finish = page.querySelector('.finish');
  if (finish) paintFinish(b, finish);
}

const roundOf = (value) => (value === THIRD ? THIRD : Number(value));
const lower = (s) => (/^Round/.test(s) ? s.toLowerCase() : `the ${s.toLowerCase()}${s === 'Third place' ? ' match' : ''}`);

// Where the button under a finished round leads. Not to the winner while the
// third place match is open, and past the final when that is already played.
function roundAfter(b, r) {
  const order = playOrder(b);
  const next = order[order.indexOf(r) + 1] ?? b.picks.length;
  if (next === b.picks.length - 1 && r === THIRD && winner(b) !== null) return b.picks.length;
  return next === b.picks.length && !isFinished(b) ? THIRD : next;
}

function paintFinish(b, box) {
  const who = winner(b);
  if (who === null) { round = firstOpenRound(b); render(); return; }
  const rounds = b.picks.length;
  const list = el('ol', { class: 'run' });
  for (const step of runOf(b, who)) {
    const text = step.bye ? 'Bye' : `beat ${b.names[step.opponent]}`;
    const score = step.score[0] || step.score[1] ? `${step.score[0] || '–'} : ${step.score[1] || '–'}` : '';
    list.append(el('li', {}, el('span', { class: 'when' }, roundName(step.round, rounds)), el('span', { class: 'what', dir: 'auto' }, text), el('span', { class: 'how' }, score)));
  }
  const places = el('ol', { class: 'places' }, ...placings(b).map(({ place, entrant, joint }) => el('li', { 'data-place': String(place) },
    el('span', { class: 'place' }, el('span', { class: 'sr' }, joint ? 'Joint ' : ''), ordinal(place)),
    el('span', { class: 'who', dir: 'auto' }, el('span', {}, b.names[entrant])))));
  if (!isFinished(b)) {
    const go = el('button', { type: 'button', class: 'link' }, 'Still to play');
    go.addEventListener('click', goToThird);
    places.append(el('li', { 'data-place': '3', class: 'open' }, el('span', { class: 'place' }, ordinal(3)), go));
  }
  box.replaceChildren(places, el('h2', {}, `${b.names[who]}'s matches`), list);
}

function openRound(r, { focus = false } = {}) {
  round = r;
  current = null;
  render();
  stage.scrollTop = 0;
  const tab = $('tabs').querySelector('[aria-current]');
  tab?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm.matches ? 'instant' : 'smooth' });
  if (focus) tab?.focus({ preventScroll: true });
}

// ---------- putting it on screen ----------

let built = ''; // what the elements on screen were made for
let builtSize = '';

function render() {
  const b = shown();
  const live = Boolean(bracket);
  document.body.dataset.mode = live ? 'live' : 'setup';
  document.body.dataset.view = view();
  $('setup').hidden = live;
  $('tabs').hidden = view() !== 'rounds';
  document.title = b?.title ? `${b.title} · Brackets` : 'Brackets, a single elimination bracket maker';
  if (!b) return;

  // Undo can take the third place match away while its tab is open.
  if (view() === 'rounds' && round !== b.picks.length && !playOrder(b).includes(round)) round = firstOpenRound(b);

  // Rebuilding throws away focus and scroll, so only when the shape changes.
  const shape = view() === 'sheet'
    ? JSON.stringify(['sheet', live, b.names.length, b.seeded, b.third, columnWidth(b), splitChoice, presenting])
    : JSON.stringify(['rounds', b.names.length, b.third, round]);
  const size = view() === 'sheet' ? `${stage.clientWidth} ${stage.clientHeight}` : '';
  // A phone keyboard sliding up is a resize too, and must not close the field.
  const typing = document.activeElement?.matches('.score') && shape === built;
  if (shape !== built || (size !== builtSize && !typing)) {
    const hadFocus = stage.contains(document.activeElement) && document.activeElement !== stage;
    built = shape;
    builtSize = size;
    if (view() === 'sheet') {
      const keepZoom = zoomMode === 'free' ? zoom : null;
      const place = [stage.scrollLeft, stage.scrollTop];
      buildSheet(b);
      if (keepZoom === null) applyZoom(autoZoom(layout), { keep: false });
      else {
        applyZoom(keepZoom, { keep: false });
        stage.scrollTo({ left: place[0], top: place[1], behavior: 'instant' });
      }
    } else buildRounds(b);
    if (current !== null && !sides.has(current)) current = null;
    if (hadFocus && current !== null) sides.get(current)?.btn.focus({ preventScroll: true });
  }
  if (view() === 'sheet') paintSheet(b);
  else paintRounds(b);
  pickCurrent();
  paintMark();
  if (live) paintBar(b);
  sayPlaces(live ? b : null);
  if (!$('names').hidden) paintNames();
}

// The places as one sentence, read out when one is decided.
function sayPlaces(b) {
  const list = b ? placings(b).map(({ place, entrant, joint }) => `${joint ? 'joint ' : ''}${ordinal(place)} ${b.names[entrant]}`) : [];
  const open = b && winner(b) !== null && !isFinished(b) ? ' The third place match is still to play.' : '';
  const text = list.length ? `Places: ${list.join(', ')}.${open}` : '';
  if ($('places').textContent !== text) $('places').textContent = text;
}

function paintBar(b) {
  const rounds = b.picks.length;
  const order = playOrder(b);
  let total = 0;
  let played = 0;
  for (const r of order) {
    const p = roundProgress(b, r);
    total += p.total;
    played += p.played;
  }
  $('progress').textContent = `${played} of ${plural(total, 'match', 'matches')} played`;
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  $('view-sheet').setAttribute('aria-pressed', String(view() === 'sheet'));
  $('view-rounds').setAttribute('aria-pressed', String(view() === 'rounds'));
  $('split').hidden = b.names.length < 5;
  $('split').setAttribute('aria-pressed', String(Boolean(layout?.twoSided)));
  const jump = $('jump');
  if (jump.dataset.for !== order.join()) {
    jump.dataset.for = order.join();
    jump.replaceChildren(el('option', { value: '' }, 'Go to'), ...order.map((r) => el('option', { value: String(r) }, roundName(r, rounds))));
  }
  jump.value = '';
  const menuThird = $('menu-third');
  menuThird.hidden = !canPlayThird(b.names.length);
  menuThird.textContent = b.third ? 'Remove the third place match' : 'Add a third place match';
}

// ---------- renaming ----------

function openNames(entrant = 0) {
  $('names').hidden = false;
  $('names-open').setAttribute('aria-expanded', 'true');
  const list = $('names-list');
  list.replaceChildren(...bracket.names.map((_, e) => el('li', {}, el('input', { type: 'text', maxlength: '60', autocomplete: 'off', spellcheck: 'false', 'data-entrant': String(e), 'aria-label': `Entrant ${e + 1}`, dir: 'auto' }))));
  paintNames();
  render();
  const input = list.querySelectorAll('input')[entrant];
  input?.scrollIntoView({ block: 'nearest' });
  input?.focus();
  input?.select();
}
function paintNames() {
  for (const input of $('names-list').querySelectorAll('input')) {
    const name = bracket.names[Number(input.dataset.entrant)];
    if (document.activeElement !== input && input.value !== name) input.value = name;
  }
}
function closeNames(back = true) {
  if ($('names').hidden) return;
  $('names').hidden = true;
  $('names-open').setAttribute('aria-expanded', 'false');
  if (back) { render(); $('names-open').focus(); }
}

// ---------- sharing, printing, saving ----------

const linkFor = (b) => `${location.origin}${location.pathname}#b=${toLink(b)}`;

function openShare() {
  $('link').value = linkFor(bracket);
  $('copy').textContent = 'Copy link';
  $('native-share').hidden = !navigator.share;
  $('share').showModal();
  $('copy').focus();
}

async function copyLink() {
  const input = $('link');
  try {
    await navigator.clipboard.writeText(input.value);
    $('copy').textContent = 'Copied';
  } catch {
    // No clipboard access: leave the link selected so Ctrl+C finishes the job.
    input.focus();
    input.select();
    $('copy').textContent = 'Press Ctrl+C';
  }
}

function fillPaper() {
  const b = shown();
  const real = bracket || (preview && preview.ghostFrom === b?.names.length);
  $('paper').replaceChildren(...(b && real ? svgPages(b, columnWidth(b)) : []));
}

const fileName = (b) => `${(b.title || 'bracket').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'bracket'}.png`;

async function saveImage() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  try {
    const blob = await sheetImage(bracket, {
      colW: columnWidth(bracket),
      split: layout ? layout.twoSided : bracket.names.length > 16,
      theme: { bg: v('--bg'), ink: v('--ink'), soft: v('--soft'), line: v('--line'), mark: v('--mark'), markInk: v('--on-mark'), markLine: v(`--${document.documentElement.dataset.theme === 'light' ? 'ink' : 'mark'}`) },
    });
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: fileName(bracket) }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch {
    toast('The image could not be made here. Print to PDF works instead.');
  }
}

function openLink(code, { replaceUrl = true } = {}) {
  const b = fromLink(code);
  // Out of the address bar, or a reload would undo everything done since.
  if (replaceUrl) history.replaceState(null, '', location.pathname + location.search);
  if (!b) {
    toast('That link is cut short or damaged, so there is no bracket in it. Ask for a new one.');
    return false;
  }
  const mine = toLink(b);
  const same = store.savedBrackets().find((x) => toLink(x.bracket) === mine);
  open(b, same?.id ?? null);
  toast('Opened from a link and saved as your own copy.');
  return true;
}

// ---------- saved brackets ----------

function openSaved() {
  const list = $('saved-list');
  const items = store.savedBrackets();
  list.replaceChildren(...items.map(({ id, at, bracket: b }) => {
    const who = winner(b);
    const state = who !== null ? `won by ${b.names[who]}${isFinished(b) ? '' : ', third place to play'}` : hasResults(b) ? 'in play' : 'not started';
    const openBtn = el('button', { type: 'button', class: 'saved-open' },
      el('b', { dir: 'auto' }, b.title || `${b.names[0]}, ${b.names[1]}${b.names.length > 2 ? ` and ${b.names.length - 2} more` : ''}`),
      el('small', {}, `${plural(b.names.length, 'entrant')}, ${state}. ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`));
    openBtn.addEventListener('click', () => {
      const found = store.openBracket(id);
      $('saved').close();
      if (found) open(found.bracket, found.id);
    });
    const del = el('button', { type: 'button', class: 'link' }, 'Delete');
    del.setAttribute('aria-label', `Delete ${b.title || 'this bracket'}`);
    del.addEventListener('click', () => {
      store.deleteBracket(id);
      if (id === bracketId) openSetup(null);
      openSavedAgain();
      toast('Bracket deleted.', { label: 'Undo', run: () => { const r = store.saveBracket(id, b); open(b, r.id); $('saved').close(); } });
    });
    return el('li', {}, openBtn, del);
  }));
  if (!items.length) list.append(el('li', { class: 'help' }, 'Nothing here yet. A bracket is saved when you start it.'));
  if (!$('saved').open) $('saved').showModal();
}
const openSavedAgain = () => { if ($('saved').open) openSaved(); };

// ---------- fullscreen ----------

function present(on) {
  if (on === presenting || (on && !bracket)) return;
  presenting = on;
  document.body.classList.toggle('presenting', on);
  zoomMode = 'auto';
  if (on) {
    $('full-title').textContent = bracket.title;
    // Not every phone has this. The bars are hidden either way.
    document.documentElement.requestFullscreen?.().catch(() => {});
    $('full-exit').focus({ preventScroll: true });
  } else {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  render();
}

// ---------- theme ----------

function setTheme(theme, keep = true) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#fafaf8' : '#161714';
  $('menu-theme').textContent = theme === 'light' ? 'Dark sheet' : 'Light sheet';
  if (keep) store.setting('theme', theme);
}

// ---------- listening ----------

$('list').addEventListener('input', updateSetup);
$('list').addEventListener('scroll', () => { $('gutter').scrollTop = $('list').scrollTop; });
$('setup').addEventListener('change', (e) => { if (e.target !== $('list')) updateSetup(); });
$('setup').addEventListener('submit', (e) => { e.preventDefault(); start(); });
$('example').addEventListener('click', () => { $('list').value = EXAMPLE.join('\n'); updateSetup(); $('list').focus(); });
$('reshuffle').addEventListener('click', () => { draftSeed = Math.floor(Math.random() * 1e9); updateSetup(); });

$('title').addEventListener('input', () => { if (!bracket) updateSetup(); });
$('title').addEventListener('change', () => { if (bracket) commit(setTitle(bracket, $('title').value)); });
$('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('title').blur(); });

stage.addEventListener('click', (e) => {
  const box = e.target.closest('.side');
  if (!box || !e.target.closest('.name')) return;
  setCurrent(box.dataset.key);
  choose(box.dataset.key, e.detail > 0);
});
stage.addEventListener('change', (e) => {
  if (!e.target.matches('.score')) return;
  const s = sides.get(e.target.closest('.side').dataset.key);
  commit(setScore(bracket, s.r, s.m, s.side, e.target.value));
});
stage.addEventListener('focusin', (e) => {
  const box = e.target.closest('.side');
  if (!box) return;
  setCurrent(box.dataset.key);
  if (e.target.matches('.score')) e.target.select();
  if (e.target.matches(':focus-visible')) mark(sides.get(box.dataset.key).entrant);
});
stage.addEventListener('focusout', () => mark(null));
stage.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  const box = e.target.closest('.side');
  mark(box ? sides.get(box.dataset.key)?.entrant ?? null : null);
});
stage.addEventListener('pointerleave', () => mark(null));
function mark(entrant) {
  if (marked === entrant) return;
  marked = entrant;
  paintMark();
}

// Arrows walk the bracket: up and down a round, sideways between rounds.
function neighbour(s, key) {
  const row = (list, d) => list[list.indexOf(s) + d]?.key;
  const all = [...sides.values()];
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const d = key === 'ArrowUp' ? -1 : 1;
    if (view() === 'rounds') return row(all, d);
    // The third place match stands under the final, though it comes before it.
    const last = bracket.picks.length - 1;
    const column = (r) => all.filter((x) => x.r === r);
    return row(s.r === last || s.r === THIRD ? [...column(last), ...column(THIRD)] : column(s.r), d);
  }
  if (view() === 'rounds') return undefined;
  if (s.r === THIRD) {
    // Back to where this player lost, or will.
    const from = layout.twoSided ? Number(key === 'ArrowRight') : s.side;
    if (key === 'ArrowRight' && !layout.twoSided) return undefined;
    const semis = bracket.picks.length - 2;
    const pick = matchPick(bracket, semis, from);
    return keyOf(semis, 2 * from + (pick === null ? 0 : 1 - pick));
  }
  const inwards = (key === 'ArrowRight') !== s.box.classList.contains('mirror');
  if (inwards) {
    if (s.r === bracket.picks.length - 1) return layout.twoSided ? keyOf(s.r, 1 - s.i) : undefined;
    return keyOf(s.r + 1, s.m);
  }
  if (s.r === 0) return undefined;
  return [keyOf(s.r - 1, 2 * s.i), keyOf(s.r - 1, 2 * s.i + 1)].find((k) => sides.has(k));
}

stage.addEventListener('keydown', (e) => {
  if (!bracket || e.ctrlKey || e.metaKey || e.altKey) return;
  const box = e.target.closest?.('.side');
  const s = box ? sides.get(box.dataset.key) : null;

  if (e.target.matches?.('.score')) {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const other = sides.get(keyOf(s.r, s.r === THIRD ? 1 - s.side : 2 * s.m + 1 - s.side));
      if (e.key === 'Enter' && s.side === 1) s.btn.focus();
      else other.score.focus();
    } else if (e.key === 'Escape') {
      e.target.value = matchScore(bracket, s.r, s.m)[s.side];
      s.btn.focus();
    }
    return;
  }
  if (s && e.key.startsWith('Arrow')) {
    const to = neighbour(s, e.key);
    e.preventDefault();
    if (to) { setCurrent(to); const t = sides.get(to); t.btn.focus({ preventScroll: true }); t.box.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    return;
  }
  if (s && /^\d$/.test(e.key) && !s.score.hidden) { s.score.focus(); return; } // the digit lands in the field
  if (s && e.key === 'F2' && s.entrant !== null) { e.preventDefault(); openNames(s.entrant); return; }
  if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.2);
  else if (e.key === '-') zoomTo(zoom / 1.2);
  else if (e.key === 'f' || e.key === 'F') zoomFit();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && presenting && !document.fullscreenElement) present(false);
  if (e.key === 'Escape' && !$('names').hidden && $('names').contains(e.target)) closeNames();
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || !bracket || e.target.matches('input, textarea, select') || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  if (k === 'y') { e.preventDefault(); redo(); }
});

// Ctrl and the wheel, which is also what a trackpad pinch sends.
stage.addEventListener('wheel', (e) => {
  if (!e.ctrlKey || view() !== 'sheet' || !bracket) return;
  e.preventDefault();
  const area = stage.getBoundingClientRect();
  const px = e.clientX - area.left;
  const py = e.clientY - area.top;
  const before = zoom;
  const x = stage.scrollLeft + px;
  const y = stage.scrollTop + py;
  zoomMode = 'free';
  applyZoom(zoom * Math.exp(-e.deltaY * 0.0022), { keep: false });
  stage.scrollTo({ left: x * (zoom / before) - px, top: y * (zoom / before) - py, behavior: 'instant' });
}, { passive: false });

// Drag the empty part of the sheet to move it. Touch already scrolls.
stage.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0 || view() !== 'sheet') return;
  if (e.target.closest('button, input')) return;
  const from = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };
  // Not on the scrollbars.
  const area = stage.getBoundingClientRect();
  if (e.clientX - area.left > stage.clientWidth || e.clientY - area.top > stage.clientHeight) return;
  stage.setPointerCapture(e.pointerId);
  stage.classList.add('dragging');
  const move = (ev) => stage.scrollTo({ left: from.left - ev.clientX + from.x, top: from.top - ev.clientY + from.y, behavior: 'instant' });
  const stop = () => {
    stage.classList.remove('dragging');
    stage.removeEventListener('pointermove', move);
  };
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', stop, { once: true });
  stage.addEventListener('pointercancel', stop, { once: true });
});

$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('jump').addEventListener('change', (e) => { if (e.target.value !== '') jumpTo(roundOf(e.target.value)); e.target.value = ''; });
$('split').addEventListener('click', () => { splitChoice = !layout.twoSided; zoomMode = 'auto'; render(); });
$('view-sheet').addEventListener('click', () => { viewChoice = 'sheet'; render(); });
$('view-rounds').addEventListener('click', () => { viewChoice = 'rounds'; round = firstOpenRound(bracket); render(); });
$('zoom-in').addEventListener('click', () => zoomTo(zoom * 1.2));
$('zoom-out').addEventListener('click', () => zoomTo(zoom / 1.2));
$('zoom-fit').addEventListener('click', zoomFit);
$('full').addEventListener('click', () => present(true));
$('full-exit').addEventListener('click', () => present(false));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) present(false); });
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) openRound(roundOf(b.dataset.round), { focus: true }); });

$('names-open').addEventListener('click', () => ($('names').hidden ? openNames() : closeNames()));
$('names-close').addEventListener('click', () => closeNames());
$('names-list').addEventListener('change', (e) => {
  const entrant = Number(e.target.dataset.entrant);
  commit(renameEntrant(bracket, entrant, e.target.value));
  e.target.value = bracket.names[entrant];
});
$('names-list').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const all = [...$('names-list').querySelectorAll('input')];
  const next = all[all.indexOf(e.target) + 1];
  if (next) { next.focus(); next.select(); } else e.target.blur();
});

$('share-open').addEventListener('click', openShare);
$('copy').addEventListener('click', copyLink);
$('link').addEventListener('focus', () => $('link').select());
$('native-share').addEventListener('click', () => navigator.share({ title: bracket.title || 'Bracket', url: $('link').value }).catch(() => {}));
$('save-image').addEventListener('click', saveImage);
$('print').addEventListener('click', () => { $('share').close(); window.print(); });
window.addEventListener('beforeprint', fillPaper);
window.addEventListener('afterprint', () => $('paper').replaceChildren());

const actions = {
  new: () => { openSetup(null); $('list').focus(); },
  again: () => { openSetup({ title: bracket.title, text: bracket.names.join('\n'), random: true, third: bracket.third, seed: Math.floor(Math.random() * 1e9) }); $('list').focus(); },
  saved: openSaved,
  third: toggleThird,
  image: saveImage,
  print: () => window.print(),
  full: () => present(true),
  theme: () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'),
  keys: () => $('keys').showModal(),
};
$('menu').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-do]');
  if (!btn) return;
  $('menu').hidePopover?.();
  actions[btn.dataset.do]();
});
for (const box of document.querySelectorAll('dialog')) {
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-close]')) box.close(); });
}

window.addEventListener('hashchange', () => {
  const hit = /^#b=(.+)$/.exec(location.hash);
  if (hit) openLink(hit[1]);
});
let resizing;
new ResizeObserver(() => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(render);
}).observe(stage);
narrow.addEventListener('change', render);

// ---------- go ----------

setTheme(document.documentElement.dataset.theme, false);
const hit = /^#b=(.+)$/.exec(location.hash);
if (!hit || !openLink(hit[1])) {
  const last = store.restore();
  if (last.bracket) open(last.bracket, last.id);
  else openSetup(last.draft);
}
// Column widths are measured, so measure again once the real font is in.
document.fonts?.ready.then(() => { built = ''; render(); });
