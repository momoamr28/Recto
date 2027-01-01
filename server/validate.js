// Everything the browser sends is rebuilt field by field here; unknown fields are dropped.
export class BadInput extends Error {}

const ID = /^[a-z]_[A-Za-z0-9_-]{6,60}$/;
const num = (v, min, max) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new BadInput('Invalid number');
  return v;
};
const str = (v, max) => {
  if (typeof v !== 'string' || v.length > max) throw new BadInput('Invalid text');
  return v;
};
const id = (v, prefix) => {
  if (typeof v !== 'string' || !ID.test(v) || v[0] !== prefix) throw new BadInput('Invalid id');
  return v;
};
const MAX_TIME = 32503680000000; // year 3000

const KINDS = {
  d: (x) => ({ name: str(x.name, 120), created: num(x.created, 0, MAX_TIME) }),
  c: (x) => ({
    deck: id(x.deck, 'd'), front: str(x.front, 4000), back: str(x.back, 4000),
    hook: str(x.hook ?? '', 1000), created: num(x.created, 0, MAX_TIME), pos: num(x.pos ?? 0, 0, 1e7),
  }),
  p: (x) => ({
    ivl: num(x.ivl, 0, 36500), ease: num(x.ease, 1, 5), due: num(x.due, 0, MAX_TIME),
    reps: num(x.reps, 0, 1e6), lapses: num(x.lapses, 0, 1e6), last: num(x.last, 0, MAX_TIME),
  }),
  s: (x) => {
    if (typeof x.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(x.date)) throw new BadInput('Invalid date');
    return { date: x.date, n: num(x.n, 0, 1e6), ok: num(x.ok, 0, 1e6) };
  },
};

export function cleanChange(x) {
  if (!x || typeof x !== 'object') throw new BadInput('Invalid change');
  const kind = typeof x.id === 'string' ? x.id[0] : '';
  if (!Object.hasOwn(KINDS, kind)) throw new BadInput('Invalid id');
  id(x.id, kind);
  const mtime = Math.min(num(x.mtime, 0, MAX_TIME), Date.now());
  const deleted = x.deleted === true;
  if (!deleted && (!x.data || typeof x.data !== 'object')) throw new BadInput('Invalid data');
  return { id: x.id, mtime, deleted, data: deleted ? null : KINDS[kind](x.data) };
}

export function username(v) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9_.-]{3,32}$/.test(s)) {
    throw new BadInput('Use 3 to 32 letters, numbers, dots, dashes or underscores for the username.');
  }
  return s;
}

export function newPassword(v) {
  if (typeof v !== 'string' || v.length < 10 || v.length > 200) {
    throw new BadInput('Use a password of at least 10 characters.');
  }
  return v;
}

// For checking an existing password: same shape limits, no hints.
export const givenPassword = (v) => (typeof v === 'string' && v.length <= 200 ? v : '');
