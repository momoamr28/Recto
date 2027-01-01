// Local-first data: every change is saved in this browser at once, then synced when there is a connection.
import { useSyncExternalStore } from 'react';
import { dateKey, schedule } from './schedule.js';

const items = new Map(); // id -> { id, mtime, deleted, data, dirty }
let meta = { user: null, rev: 0, device: '' };
let idb;
let version = 0;
let cache = null;
const listeners = new Set();
export const status = { state: 'idle', message: '' };

const request = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (t) => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });

function changed() { version++; cache = null; listeners.forEach((f) => f()); }
export const useStore = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => version);
function setStatus(state, message = '') {
  if (status.state === state && status.message === message) return;
  status.state = state; status.message = message; version++; listeners.forEach((f) => f());
}

export async function openStore() {
  const r = indexedDB.open('recto', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
  idb = await request(r);
  const t = idb.transaction(['items', 'meta']);
  const [saved, m] = await Promise.all([request(t.objectStore('items').getAll()), request(t.objectStore('meta').get('meta'))]);
  if (m) meta = m;
  saved.forEach((x) => items.set(x.id, x));
  changed();
  return meta.user;
}

let writing = Promise.resolve();
function persist(list) {
  const m = { ...meta };
  writing = writing.catch(() => {}).then(async () => {
    const t = idb.transaction(['items', 'meta'], 'readwrite');
    list.forEach((x) => t.objectStore('items').put(x));
    t.objectStore('meta').put(m, 'meta');
    await finished(t);
  });
  writing.catch((err) => { console.error(err); setStatus('error', 'This browser could not save. Check its storage space.'); });
  return writing;
}

export async function wipe() {
  clearTimeout(timer);
  items.clear();
  meta = { user: null, rev: 0, device: '' };
  await writing.catch(() => {});
  const t = idb.transaction(['items', 'meta'], 'readwrite');
  t.objectStore('items').clear();
  t.objectStore('meta').clear();
  await finished(t);
  setStatus('idle');
  changed();
}

export async function useAccount(username) {
  if (meta.user && meta.user !== username) await wipe();
  if (!meta.user) { meta = { user: username, rev: 0, device: crypto.randomUUID().slice(0, 8) }; await persist([]); }
  changed();
  sync();
}
export const account = () => meta.user;
export const unsynced = () => [...items.values()].filter((x) => x.dirty).length;

// ---------- reading ----------
export function view() {
  if (cache) return cache;
  const decks = [];
  const byDeck = new Map();
  const prog = new Map();
  const days = new Map();
  for (const x of items.values()) {
    if (x.deleted) continue;
    if (x.id[0] === 'd') decks.push({ id: x.id, ...x.data });
    else if (x.id[0] === 'p') prog.set(x.id.slice(2), x.data);
    else if (x.id[0] === 's') {
      const d = days.get(x.data.date) || { n: 0, ok: 0 };
      days.set(x.data.date, { n: d.n + x.data.n, ok: d.ok + x.data.ok });
    }
  }
  const known = new Set(decks.map((d) => d.id));
  for (const x of items.values()) {
    if (x.id[0] !== 'c' || x.deleted || !known.has(x.data.deck)) continue;
    const card = { id: x.id, ...x.data, prog: prog.get(x.id.slice(2)) };
    if (!byDeck.has(card.deck)) byDeck.set(card.deck, []);
    byDeck.get(card.deck).push(card);
  }
  byDeck.forEach((l) => l.sort((a, b) => a.created - b.created || a.pos - b.pos));
  decks.sort((a, b) => b.created - a.created);
  cache = { decks, cards: (id) => byDeck.get(id) || [], all: [...byDeck.values()].flat(), days };
  return cache;
}

// ---------- writing ----------
const newId = (kind) => `${kind}_${crypto.randomUUID()}`;
function put(list) {
  const now = Date.now();
  const saved = list.map(({ id, data, deleted = false }) => {
    const x = { id, data: deleted ? null : data, deleted, dirty: 1, mtime: Math.max(now, (items.get(id)?.mtime ?? 0) + 1) };
    items.set(id, x);
    return x;
  });
  persist(saved);
  changed();
  later(1200);
}

export function createDeck(name, cards) {
  const id = newId('d');
  put([{ id, data: { name: name.trim().slice(0, 120) || 'Untitled deck', created: Date.now() } }, ...cardItems(id, cards)]);
  return id;
}
const cardItems = (deck, cards) => cards.map((c, pos) => ({
  id: newId('c'), data: { deck, front: c.front, back: c.back, hook: c.hook || '', created: Date.now(), pos },
}));
export const addCards = (deck, cards) => put(cardItems(deck, cards));
export const renameDeck = (id, name) => put([{ id, data: { ...items.get(id).data, name: name.trim().slice(0, 120) || 'Untitled deck' } }]);
export const editCard = (id, patch) => { if (items.get(id)?.data) put([{ id, data: { ...items.get(id).data, ...patch } }]); };
export function deleteCards(ids) {
  put(ids.flatMap((id) => [{ id, deleted: true }, ...(items.has(`p_${id.slice(2)}`) ? [{ id: `p_${id.slice(2)}`, deleted: true }] : [])]));
}
export function deleteDeck(id) {
  deleteCards(view().cards(id).map((c) => c.id));
  put([{ id, deleted: true }]);
}
export function countAnswer(ok) {
  const date = dateKey();
  const id = `s_${date}_${meta.device}`; // one counter per device, added up when shown
  const d = items.get(id)?.data || { date, n: 0, ok: 0 };
  put([{ id, data: { date, n: d.n + 1, ok: d.ok + (ok ? 1 : 0) } }]);
}
export function grade(cardId, g) {
  if (!items.get(cardId) || items.get(cardId).deleted) return;
  const id = `p_${cardId.slice(2)}`;
  const next = schedule(items.get(id)?.data, g);
  if (next) put([{ id, data: next }]);
}

// ---------- sync ----------
export async function api(path, body, options = {}) {
  const res = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', 'X-Recto': '1' } : {},
    body: body && JSON.stringify(body),
    ...options,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || 'The server had a problem. Try again in a moment.'), { status: res.status });
  return out;
}

let timer;
let running = false;
let again = false;
const later = (ms) => { clearTimeout(timer); timer = setTimeout(sync, ms); };

function batch() {
  const out = [];
  let size = 0;
  for (const x of items.values()) {
    if (!x.dirty) continue;
    size += JSON.stringify(x.data ?? '').length * 3 + 100; // Arabic takes up to 3 bytes a letter with escapes
    if (out.length && (out.length >= 400 || size > 800_000)) break;
    out.push(x);
  }
  return out;
}

export async function sync() {
  if (!meta.user) return;
  if (running) { again = true; return; }
  running = true;
  again = false;
  const user = meta.user;
  setStatus('syncing');
  try {
    let more = true;
    while (more) {
      const sent = batch();
      const res = await api('sync', { since: meta.rev, changes: sent.map(({ id, mtime, deleted, data }) => ({ id, mtime, deleted, data })) });
      if (meta.user !== user) return;
      const touched = new Map();
      for (const x of sent) {
        const mine = items.get(x.id);
        if (mine === x) { const clean = { ...x, dirty: 0 }; items.set(x.id, clean); touched.set(x.id, clean); }
      }
      if (res.restart) {
        // The server lost its data (new database): send everything from this device again.
        for (const x of items.values()) { const d = { ...x, dirty: 1 }; items.set(x.id, d); touched.set(x.id, d); }
      }
      for (const x of res.items) {
        const mine = items.get(x.id);
        if (mine?.dirty && mine.mtime > x.mtime) continue;
        const next = { ...x, dirty: 0 };
        items.set(x.id, next);
        touched.set(x.id, next);
      }
      meta = { ...meta, rev: res.rev };
      if (touched.size || res.items.length) { await persist([...touched.values()]); }
      if (res.items.length) changed();
      more = res.more || batch().length > 0;
    }
    setStatus('synced');
  } catch (err) {
    if (err.status === 401) setStatus('signedout', 'Sign in again to keep syncing.');
    else if (err.status) { setStatus('error', err.message); later(15_000); }
    else setStatus('offline');
  } finally {
    running = false;
    if (again) later(300);
  }
}

export function watchSync() {
  const visible = () => { if (document.visibilityState === 'visible') sync(); else if (unsynced()) sync(); };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('online', sync);
  window.addEventListener('offline', () => setStatus('offline'));
  setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) sync(); }, 20_000);
}
