// Saved brackets, in this browser only. Everything here copes with storage
// being full, blocked or holding something unexpected: the page must open.

import { OLD_KEY, migrateOld, pack, unpack } from './bracket.js';

const KEY = 'brackets';
const KEEP = 50;

const read = () => {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (data && typeof data === 'object' && Array.isArray(data.list)) return data;
  } catch { /* nothing usable */ }
  return null;
};

// Always starts from what is stored now, so two open tabs do not wipe out
// each other's brackets.
function change(edit) {
  const data = read() ?? { list: [], current: null, draft: null };
  edit(data);
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function saveBracket(id, bracket) {
  const key = id ?? newId();
  const saved = change((d) => {
    d.list = [{ id: key, at: Date.now(), b: pack(bracket) }, ...d.list.filter((x) => x.id !== key)].slice(0, KEEP);
    d.current = key;
  });
  return { id: key, saved };
}

export function savedBrackets() {
  return (read()?.list ?? [])
    .map((x) => ({ id: x?.id, at: x?.at, bracket: unpack(x?.b) }))
    .filter((x) => x.id && x.bracket);
}

export const openBracket = (id) => {
  const found = savedBrackets().find((x) => x.id === id) ?? null;
  if (found) change((d) => { d.current = id; });
  return found;
};

export const deleteBracket = (id) => change((d) => {
  d.list = d.list.filter((x) => x.id !== id);
  if (d.current === id) d.current = null;
});

export const saveDraft = (draft) => change((d) => { d.draft = draft; d.current = null; });
export const clearDraft = () => change((d) => { d.draft = null; });

// What to show when the page opens: { id, bracket } or { draft }.
export function restore() {
  const data = read();
  if (data) {
    const open = savedBrackets().find((x) => x.id === data.current);
    if (open) return open;
    const d = data.draft;
    if (d && typeof d.text === 'string') return { draft: d };
    return { draft: null };
  }
  let old = null;
  try {
    old = localStorage.getItem(OLD_KEY);
  } catch { /* storage is blocked */ }
  const moved = old ? migrateOld(old) : null;
  if (moved?.bracket) return { bracket: moved.bracket, id: saveBracket(null, moved.bracket).id };
  return { draft: moved ? { text: moved.names.join('\n') } : null };
}

export function setting(name, value) {
  const key = `brackets.${name}`;
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* storage is blocked */ }
  return value ?? null;
}
