import { randomUUID } from 'node:crypto';

/*
 * How sync works
 * - Everything (decks, cards, progress, daily counts) is an "item" with a client-made id.
 * - The newest edit of an item wins (mtime). Progress is a separate item from the card text,
 *   so fixing a typo on the PC never overwrites what was studied on the phone.
 * - Each stored change gets the user's next revision number (rev). A device asks for
 *   "everything after rev N", so it only downloads what it is missing.
 */
const LOCK_MS = 60_000; // longer than the function may run
const MAX_ITEMS = 60_000;
const PAGE_ITEMS = 1500;
const PAGE_CHARS = 1_500_000;

export class Busy extends Error {}
export class Full extends Error {}

export async function push(c, userId, changes) {
  if (!changes.length) return;
  const lock = randomUUID();
  const user = await takeLock(c, userId, lock);
  try {
    if (await c.items.countDocuments({ userId }, { limit: MAX_ITEMS + 1 }) + changes.length > MAX_ITEMS) {
      const known = await c.items.countDocuments({ userId, id: { $in: changes.map((x) => x.id) } });
      const total = await c.items.countDocuments({ userId });
      if (total + changes.length - known > MAX_ITEMS) throw new Full();
    }
    let rev = user.rev;
    const ops = changes.map((x) => ({
      updateOne: {
        filter: { userId, id: x.id, mtime: { $lt: x.mtime } },
        update: { $set: { mtime: x.mtime, deleted: x.deleted, data: x.data, rev: ++rev } },
        upsert: true,
      },
    }));
    try {
      await c.items.bulkWrite(ops, { ordered: false });
    } catch (err) {
      // Duplicate key = the server already has a newer version of that item, which is fine.
      const errors = [err.writeErrors ?? []].flat();
      if (!errors.length || errors.some((e) => e.code !== 11000)) throw err;
    }
    // Readers only look up to user.rev, so raising it last means nobody can skip a half-written push.
    await c.users.updateOne({ _id: userId, lock }, { $set: { rev }, $unset: { lock: '', lockUntil: '' } });
  } catch (err) {
    await c.users.updateOne({ _id: userId, lock }, { $unset: { lock: '', lockUntil: '' } });
    throw err;
  }
}

async function takeLock(c, userId, lock) {
  for (let i = 0; i < 25; i++) {
    const now = Date.now();
    const user = await c.users.findOneAndUpdate(
      { _id: userId, $or: [{ lockUntil: { $exists: false } }, { lockUntil: { $lt: now } }] },
      { $set: { lock, lockUntil: now + LOCK_MS } },
      { returnDocument: 'after' },
    );
    if (user) return user;
    await new Promise((r) => setTimeout(r, 100 + Math.random() * 150));
  }
  throw new Busy();
}

export async function pull(c, userId, since) {
  const user = await c.users.findOne({ _id: userId }, { projection: { rev: 1 } });
  const top = user?.rev ?? 0;
  // A device ahead of the server means the database was reset or restored: start over.
  if (since > top) return { rev: 0, more: true, items: [], restart: true };
  const items = [];
  let chars = 0;
  let more = false;
  const cursor = c.items.find({ userId, rev: { $gt: since, $lte: top } }).sort({ rev: 1 }).batchSize(500);
  for await (const x of cursor) {
    if (items.length >= PAGE_ITEMS || chars > PAGE_CHARS) { more = true; break; }
    items.push({ id: x.id, mtime: x.mtime, deleted: x.deleted, data: x.data, rev: x.rev });
    chars += (x.data?.front?.length ?? 0) + (x.data?.back?.length ?? 0) + (x.data?.hook?.length ?? 0) + 120;
  }
  return {
    rev: more ? items.at(-1).rev : top,
    more,
    items: items.map(({ rev, ...rest }) => rest),
  };
}
