// Spaced repetition: each success pushes the next review further away, each miss brings it back.
const DAY = 86_400_000;
export const dayStart = (t = Date.now()) => new Date(t).setHours(0, 0, 0, 0);
// Goes through the calendar, so a clock change never shifts the day.
const inDays = (n, now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
export const dateKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const isNew = (p) => !p || p.reps === 0;
export const isDue = (p, now = Date.now()) => Boolean(p) && p.reps > 0 && p.due <= now;

/*
 * grade: 'good' | 'hard' | 'miss'
 * Extra practice before a card is due only counts when it is missed:
 * otherwise drilling ten times in one evening would hide the card for months.
 */
export function schedule(prev, grade, now = Date.now(), random = Math.random) {
  const p = prev || { ivl: 0, ease: 2.5, due: 0, reps: 0, lapses: 0, last: 0 };
  const early = p.reps > 0 && p.due > now;
  if (grade !== 'miss' && early) return null;
  let { ivl, ease, lapses } = p;
  if (grade === 'miss') {
    if (p.reps > 0) lapses++;
    ease = Math.max(1.3, ease - 0.2);
    ivl = 1;
  } else if (p.reps === 0) {
    ivl = 1;
  } else {
    // Remembering after a longer wait than planned proves more, so credit the real gap.
    const waited = Math.max(ivl, Math.min(ivl * 2, Math.round((dayStart(now) - dayStart(p.last)) / DAY)));
    if (grade === 'hard') {
      ease = Math.max(1.3, ease - 0.15);
      ivl = Math.max(ivl + 1, Math.round(waited * 1.2));
    } else {
      ivl = ivl <= 1 ? 3 : Math.max(ivl + 1, Math.round(waited * ease * (0.95 + random() * 0.1)));
    }
  }
  ivl = Math.min(ivl, 365);
  return { ivl, ease: Math.round(ease * 100) / 100, due: inDays(ivl, now), reps: p.reps + 1, lapses, last: now };
}

export const BOXES = ['New', 'Learning', 'Getting there', 'Solid', 'Memorized'];
export const box = (p) => (isNew(p) ? 0 : p.ivl < 3 ? 1 : p.ivl < 10 ? 2 : p.ivl < 30 ? 3 : 4);

export function streak(days, now = Date.now()) {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  let n = 0;
  if (!days.has(dateKey(d))) d.setDate(d.getDate() - 1); // today isn't over yet
  while (days.has(dateKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
